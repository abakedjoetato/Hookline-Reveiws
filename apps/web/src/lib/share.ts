/**
 * Copying and sharing links that work on phones.
 *
 * In-app browsers (TikTok, Instagram) and older phones often have no
 * clipboard API, or refuse it, so a plain navigator.clipboard call can fail
 * silently while the button still says "Copied". These try each way in turn
 * and say honestly what happened.
 */
export type ShareOutcome = "shared" | "copied" | "dismissed" | "shown";

/** Copies text. Returns false when no way of copying worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* refused: try the old way */
  }
  try {
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.position = "fixed";
    box.style.opacity = "0";
    box.style.fontSize = "16px"; // stops iPhone zooming in
    document.body.appendChild(box);
    box.select();
    box.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    box.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Copies a link, and when even that fails shows it so it can be copied by hand.
 */
export async function copyLink(url: string): Promise<ShareOutcome> {
  if (await copyText(url)) return "copied";
  window.prompt("Copy this link:", url);
  return "shown";
}

/**
 * Phones and tablets: opens the share sheet (TikTok, Instagram, Messages...).
 * Computers: copies the link.
 */
export async function shareLink(url: string, title?: string): Promise<ShareOutcome> {
  const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  if (touch && typeof navigator.share === "function") {
    try {
      await navigator.share({ url, ...(title ? { title } : {}) });
      return "shared";
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return "dismissed";
      /* share sheet not allowed here: fall back to copying */
    }
  }
  return copyLink(url);
}
