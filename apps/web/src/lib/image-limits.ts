/** Same limits as the API: still pictures 5 MB, animated GIFs 15 MB */
export const MAX_IMAGE_MB = 5;
export const MAX_GIF_MB = 15;

/** Returns an error message when the picture is too big, else null */
export function imageTooBig(file: File, noun = "Images"): string | null {
  const gif = file.type === "image/gif";
  const limit = (gif ? MAX_GIF_MB : MAX_IMAGE_MB) * 1024 * 1024;
  if (file.size <= limit) return null;
  return gif ? `GIFs must be ${MAX_GIF_MB} MB or smaller` : `${noun} must be ${MAX_IMAGE_MB} MB or smaller`;
}

export const IMAGE_SIZE_HINT = `PNG, JPG, WebP or GIF (animated GIFs work). Big photos are shrunk to fit; GIFs up to ${MAX_GIF_MB} MB.`;
