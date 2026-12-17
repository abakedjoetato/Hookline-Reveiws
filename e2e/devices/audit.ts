import { mkdirSync, appendFileSync } from "node:fs";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";

/** Where the audit writes screenshots and findings (uploaded by CI) */
export const RESULTS_DIR = path.join(__dirname, "..", "..", "device-results");

/** Third-party hosts whose errors aren't the site's (embeds, Stripe) */
const THIRD_PARTY = /youtube|ytimg|googlevideo|soundcloud|spotify|scdn|stripe|doubleclick|google|gstatic|tiktok/i;

export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const loc = m.location()?.url ?? "";
    if (THIRD_PARTY.test(loc) || THIRD_PARTY.test(m.text())) return;
    errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 500 && !THIRD_PARTY.test(r.url())) errors.push(`http ${r.status()}: ${r.url().replace(/^https?:\/\/[^/]+/, "")}`);
  });
  page.on("requestfailed", (r) => {
    const why = r.failure()?.errorText ?? "";
    if (THIRD_PARTY.test(r.url()) || /aborted|cancel/i.test(why)) return;
    errors.push(`failed: ${r.url().replace(/^https?:\/\/[^/]+/, "")} ${why}`);
  });
  return errors;
}

export interface PageFindings {
  overflowPx: number;
  overflowing: string[];
  smallInputs: string[];
  smallTargets: string[];
  covered: string[];
  brokenImages: string[];
}

/** Checks the page as it is now: sideways scrolling, tiny controls, controls hidden under fixed bars */
export async function inspect(page: Page, touch: boolean): Promise<PageFindings> {
  return page.evaluate((touch) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const describe = (el: Element) => {
      const cls = typeof (el as HTMLElement).className === "string" ? (el as HTMLElement).className : "";
      const text = ((el as HTMLElement).innerText || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ");
      return `<${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} .${cls.split(" ").slice(0, 4).join(".")}> "${text.slice(0, 40)}"`;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const s = getComputedStyle(el);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
    };
    const clipped = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true;
      }
      return false;
    };

    const overflowPx = Math.max(0, document.documentElement.scrollWidth - vw);
    const overflowing: string[] = [];
    if (overflowPx > 1) {
      for (const el of Array.from(document.body.querySelectorAll("*"))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if ((r.right > vw + 1 || r.left < -1) && !clipped(el) && getComputedStyle(el).position !== "fixed") {
          overflowing.push(`${describe(el)} right=${Math.round(r.right)}`);
          if (overflowing.length >= 6) break;
        }
      }
    }

    // iPhone zooms the page in when a box with text under 16px gets focus
    const smallInputs: string[] = [];
    for (const el of Array.from(document.querySelectorAll("input, select, textarea"))) {
      const type = (el as HTMLInputElement).type;
      if (["checkbox", "radio", "hidden", "range", "file", "color", "submit", "button"].includes(type)) continue;
      if (!visible(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 16) smallInputs.push(`${describe(el)} ${size}px`);
    }

    const smallTargets: string[] = [];
    const covered: string[] = [];
    const interactive = Array.from(
      document.querySelectorAll("a[href], button, [role=button], select, summary, input[type=checkbox], input[type=radio]"),
    ).filter(visible);
    if (touch) {
      for (const el of interactive) {
        const r = el.getBoundingClientRect();
        // Links inside running text are fine at text size
        if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.parentElement && /^(P|LI|SPAN|LABEL)$/.test(el.parentElement.tagName)) continue;
        // A tick box with its own label can be tapped on the label too
        if (el instanceof HTMLInputElement && el.labels && el.labels.length > 0) continue;
        if (r.width < 24 || r.height < 24) smallTargets.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      // Fixed bars along the bottom: is anything still under them at the very end of the page?
      const fixed = Array.from(document.querySelectorAll("body *")).filter((el) => {
        const s = getComputedStyle(el);
        if (s.position !== "fixed" || !visible(el)) return false;
        const r = el.getBoundingClientRect();
        return r.bottom >= vh - 4 && r.top > vh / 2 && r.width > vw / 2;
      });
      for (const bar of fixed) {
        const b = bar.getBoundingClientRect();
        for (const el of interactive) {
          if (bar.contains(el) || el.closest("[role=dialog]")) continue;
          if (getComputedStyle(el).position === "fixed") continue;
          const r = el.getBoundingClientRect();
          if (r.bottom > b.top + 4 && r.top < b.bottom && r.right > b.left && r.left < b.right && r.top < vh) {
            const cx = r.left + r.width / 2;
            const cy = Math.min(r.top + r.height / 2, vh - 1);
            const hit = document.elementFromPoint(cx, cy);
            if (hit && !el.contains(hit) && bar.contains(hit)) covered.push(`${describe(el)} under ${describe(bar).slice(0, 60)}`);
          }
        }
      }
    }

    const brokenImages = Array.from(document.images)
      .filter((img) => img.complete && img.naturalWidth === 0 && visible(img))
      .map((img) => img.currentSrc.replace(/^https?:\/\/[^/]+/, "").slice(0, 100));

    return {
      overflowPx,
      overflowing,
      smallInputs: smallInputs.slice(0, 8),
      smallTargets: smallTargets.slice(0, 12),
      covered: covered.slice(0, 6),
      brokenImages: brokenImages.slice(0, 6),
    };
  }, touch);
}

export async function settle(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(600);
}

export async function shoot(page: Page, info: TestInfo, name: string, fullPage = true) {
  const dir = path.join(RESULTS_DIR, "shots", info.project.name);
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage, timeout: 20_000 }).catch(() => {});
}

export function record(info: TestInfo, entry: Record<string, unknown>) {
  mkdirSync(RESULTS_DIR, { recursive: true });
  const line = { project: info.project.name, ...entry };
  appendFileSync(path.join(RESULTS_DIR, "findings.jsonl"), JSON.stringify(line) + "\n");
  console.log(`[audit] ${JSON.stringify(line)}`);
}
