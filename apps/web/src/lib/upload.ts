"use client";

import { inAppBrowserName, normalizeImageType, scaleToFit } from "@platform/validation";
import { MAX_GIF_MB, MAX_IMAGE_MB } from "./image-limits";

/** Picture types the API stores */
export const STORED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const MB = 1024 * 1024;

/** An upload problem with a message that's fine to show the person */
export class UploadError extends Error {}

function inAppHint(): string {
  if (typeof navigator === "undefined") return "";
  const app = inAppBrowserName(navigator.userAgent);
  return app
    ? ` You're in ${app === "this app" ? "an app's" : `${app}'s`} built-in browser, which often blocks uploads. Open TheQueue in Safari or Chrome and try again.`
    : "";
}

/**
 * Sends a file straight to storage with the signed link the API gave us.
 * Reports progress (0 to 1) and tries once more if the connection drops,
 * which is common on phones moving between Wi-Fi and mobile data.
 */
export async function putFile(
  url: string,
  body: Blob,
  contentType: string,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const attempt = () =>
    new Promise<number>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => resolve(xhr.status);
      // Network failure, blocked by the browser, or the page lost its connection
      xhr.onerror = () => resolve(0);
      xhr.ontimeout = () => resolve(0);
      xhr.onabort = () => resolve(-1);
      xhr.send(body);
    });

  // Phones pause a page once the screen turns off, which kills a long upload.
  // Keep the screen on while it runs, where the browser allows it.
  let wakeLock: { release: () => Promise<void> } | null = null;
  try {
    wakeLock = (await (navigator as any).wakeLock?.request?.("screen")) ?? null;
  } catch {
    /* not supported or not allowed: upload anyway */
  }

  let status: number;
  try {
    status = await attempt();
    if (status === 0 || status >= 500) {
      onProgress?.(0);
      await new Promise((r) => setTimeout(r, 1500));
      status = await attempt();
    }
  } finally {
    wakeLock?.release().catch(() => {});
  }
  if (status >= 200 && status < 300) {
    onProgress?.(1);
    return;
  }
  if (status === -1) throw new UploadError("The upload was stopped. Try again.");
  if (status === 0) {
    throw new UploadError(
      `The upload couldn't get through. Check your connection and try again.${inAppHint()}`,
    );
  }
  if (status === 403) {
    throw new UploadError("The upload link ran out or didn't match the file. Try again.");
  }
  if (status === 413) throw new UploadError("That file is too big to upload.");
  throw new UploadError(`The upload didn't finish (error ${status}). Try again.`);
}

/** "Uploading… 42%" */
export function progressLabel(what: string, fraction: number | null): string {
  if (fraction === null) return `Uploading ${what}…`;
  return `Uploading ${what}… ${Math.min(100, Math.round(fraction * 100))}%`;
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to an <img>, which Safari decodes more types with */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function renamed(name: string, ext: string): string {
  const base = name.replace(/\.[^/.]+$/, "") || "picture";
  return `${base}.${ext}`;
}

/**
 * Gets a picked picture ready to upload. Pictures the site already takes go
 * up as they are. Anything else the browser can open (a photo over the size
 * limit, an iPhone HEIC photo, AVIF, BMP...) is resized and saved as WebP or
 * JPG first, so big phone photos and screenshots no longer get turned away.
 *
 * `allowed` is the list of types this upload accepts (logos also take SVG and
 * ICO, which are passed through untouched).
 */
export async function prepareImage(file: File, allowed: string[] = STORED_IMAGE_TYPES): Promise<File> {
  const type = normalizeImageType(file.type, file.name);
  const gif = type === "image/gif";
  const limit = (gif ? MAX_GIF_MB : MAX_IMAGE_MB) * MB;

  if (allowed.includes(type) && file.size <= limit) {
    // A renamed or damaged file would upload fine and then show as a broken
    // picture everywhere, so make sure the browser can open it first
    if (type !== "image/svg+xml" && type !== "image/x-icon") {
      try {
        (await decode(file)).close();
      } catch {
        throw new UploadError("That file isn't a picture we can open. Use a PNG, JPG, WebP or GIF image.");
      }
    }
    return type === file.type ? file : new File([file], file.name, { type });
  }
  if (gif) {
    // Re-saving would lose the animation
    throw new UploadError(`GIFs must be ${MAX_GIF_MB} MB or smaller`);
  }
  if (type === "image/svg+xml" || type === "image/x-icon") {
    if (!allowed.includes(type)) {
      throw new UploadError("SVG and ICO files only work for the site logo and icon here. Use a PNG, JPG, WebP or GIF image.");
    }
    throw new UploadError(`Images must be ${MAX_IMAGE_MB} MB or smaller`);
  }
  let picture: Awaited<ReturnType<typeof decode>>;
  try {
    picture = await decode(file);
  } catch {
    if (type === "image/heic" || type === "image/heif") {
      throw new UploadError(
        "This browser can't open iPhone HEIC photos. Choose a JPG or PNG, or take a screenshot of the photo and upload that.",
      );
    }
    throw new UploadError("Use a PNG, JPG, WebP or GIF image");
  }

  try {
    const canEncodeWebp = allowed.includes("image/webp");
    for (const [edge, quality] of [
      [2560, 0.9],
      [2048, 0.85],
      [1600, 0.8],
      [1200, 0.75],
    ] as const) {
      const size = scaleToFit(picture.width, picture.height, edge);
      if (!size.width || !size.height) break;
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.imageSmoothingQuality = "high";

      // WebP keeps see-through parts; browsers that can't make WebP give PNG back
      let out = canEncodeWebp ? await toBlob(canvas2d(canvas, ctx, picture.source, false), "image/webp", quality) : null;
      if (!out || out.type !== "image/webp") {
        // JPG has no see-through parts, so fill the background first
        out = await toBlob(canvas2d(canvas, ctx, picture.source, true), "image/jpeg", quality);
      }
      if (out && out.size <= MAX_IMAGE_MB * MB && allowed.includes(out.type)) {
        return new File([out], renamed(file.name, out.type === "image/webp" ? "webp" : "jpg"), { type: out.type });
      }
    }
  } finally {
    picture.close();
  }
  throw new UploadError(`Images must be ${MAX_IMAGE_MB} MB or smaller`);
}

function canvas2d(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  fillBackground: boolean,
): HTMLCanvasElement {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (fillBackground) {
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * The file's SHA-256 (lowercase hex), so the site can tell when the same
 * file is uploaded twice. Undefined when the browser can't work it out
 * (the upload then goes ahead and the server checks after it lands).
 */
export async function fileSha256(file: Blob): Promise<string | undefined> {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
