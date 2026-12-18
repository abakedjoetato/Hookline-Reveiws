/**
 * Which stored file to show as a song's artwork.
 *
 * A song keeps the artwork key it was sent with. When it was sent straight
 * after its artwork was uploaded, that key is the original upload: the worker
 * hadn't made the web copy (a WebP "master") yet. Originals can be iPhone HEIC,
 * TIFF or camera files that most browsers can't show, so the artwork sometimes
 * didn't load in the host's player. Prefer the web copy of the same artwork
 * once it exists, and never hand out a file browsers can't show.
 */

export interface ArtworkFiles {
  originalObjectKey: string;
  masterObjectKey?: string | null;
  thumbnailObjectKey?: string | null;
}

/** Picture files most browsers can't show (iPhone photos, print and camera formats) */
const NOT_WEB_IMAGE = /\.(heic|heif|tiff?|psd|dng|raw|cr2|nef|arw)$/i;

/** Whether browsers can show this stored image (judged by its file name) */
export function isWebImageKey(key: string | null | undefined): key is string {
  return Boolean(key && !NOT_WEB_IMAGE.test(key));
}

/**
 * @param snapshotKey the key saved with the song (may be null)
 * @param trackArtworks the track's artworks, newest first
 */
export function pickArtworkKey(snapshotKey: string | null | undefined, trackArtworks: ArtworkFiles[] = []): string | null {
  const best = (art: ArtworkFiles | undefined) =>
    [art?.masterObjectKey, art?.originalObjectKey].find(isWebImageKey) ?? null;

  if (snapshotKey) {
    // The same artwork, if it's one of the track's: use its web copy
    const same = trackArtworks.find(
      (a) => a.originalObjectKey === snapshotKey || a.masterObjectKey === snapshotKey || a.thumbnailObjectKey === snapshotKey,
    );
    const fromSame = same ? best(same) : null;
    if (fromSame) return fromSame;
    if (isWebImageKey(snapshotKey)) return snapshotKey;
    // A file browsers can't show and no web copy yet: fall back to the track's newest art
    return trackArtworks.map(best).find(Boolean) ?? null;
  }
  return trackArtworks.map(best).find(Boolean) ?? null;
}

/** Select for the artwork columns pickArtworkKey needs */
export const ARTWORK_FILES_SELECT = {
  originalObjectKey: true,
  masterObjectKey: true,
  thumbnailObjectKey: true,
} as const;
