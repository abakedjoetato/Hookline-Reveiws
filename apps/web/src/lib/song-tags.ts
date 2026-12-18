/**
 * Reads the tags saved inside a song file (title, artist, album, BPM, key and
 * cover art) right in the browser, so the upload form can fill itself in.
 *
 * Handles ID3 tags (MP3, and WAV files that carry them), WAV INFO lists, FLAC
 * and M4A/AAC. Anything it can't read is simply left out; it never throws.
 */

export interface SongTags {
  title?: string;
  artist?: string;
  album?: string;
  bpm?: number;
  key?: string;
  picture?: File;
}

const MAX_TAG_BYTES = 12 * 1024 * 1024;

async function bytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, Math.min(end, file.size)).arrayBuffer());
}

const ascii = (b: Uint8Array, start: number, len: number) =>
  Array.from(b.subarray(start, start + len), (c) => String.fromCharCode(c)).join("");

function clean(v: string | undefined): string | undefined {
  // eslint-disable-next-line no-control-regex
  const t = v?.replace(/\u0000+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 200) : undefined;
}

function bpmOf(v: string | undefined): number | undefined {
  const n = Math.round(Number.parseFloat(v ?? ""));
  return n >= 20 && n <= 400 ? n : undefined;
}

function pictureFile(data: Uint8Array, mime: string): File | undefined {
  if (data.length < 100) return undefined;
  let type = mime.toLowerCase();
  if (!type.includes("/")) type = type.includes("png") ? "image/png" : "image/jpeg";
  if (type === "image/jpg") type = "image/jpeg";
  const ext = type.split("/")[1] || "jpg";
  return new File([data.slice()], `cover.${ext}`, { type });
}

/* ------------------------------- ID3 ------------------------------------ */

function decodeText(b: Uint8Array, enc: number): string {
  try {
    if (enc === 0) return new TextDecoder("latin1").decode(b);
    if (enc === 1) {
      // UTF-16 with a byte order mark
      const le = b[0] === 0xff && b[1] === 0xfe;
      const be = b[0] === 0xfe && b[1] === 0xff;
      return new TextDecoder(be ? "utf-16be" : "utf-16le").decode(le || be ? b.subarray(2) : b);
    }
    if (enc === 2) return new TextDecoder("utf-16be").decode(b);
    return new TextDecoder("utf-8").decode(b);
  } catch {
    return "";
  }
}

/** Where a null-terminated string ends (1 or 2 zero bytes, by encoding) */
function textEnd(b: Uint8Array, from: number, enc: number): number {
  const wide = enc === 1 || enc === 2;
  for (let i = from; i < b.length; i += wide ? 2 : 1) {
    if (b[i] === 0 && (!wide || b[i + 1] === 0)) return i;
  }
  return b.length;
}

function syncsafe(b: Uint8Array, at: number) {
  return ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);
}

function removeUnsync(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < b.length; i++) {
    out.push(b[i]);
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return Uint8Array.from(out);
}

const ID3_FIELDS: Record<string, keyof SongTags> = {
  TIT2: "title",
  TT2: "title",
  TPE1: "artist",
  TP1: "artist",
  TALB: "album",
  TAL: "album",
  TBPM: "bpm",
  TBP: "bpm",
  TKEY: "key",
  TKE: "key",
};

/** Parses an ID3v2 tag that starts at byte 0 of `b` */
function parseId3(b: Uint8Array): SongTags {
  const tags: SongTags = {};
  if (ascii(b, 0, 3) !== "ID3") return tags;
  const version = b[3];
  const flags = b[5];
  const size = syncsafe(b, 6);
  let body = b.subarray(10, 10 + size);
  if (flags & 0x80 && version < 4) body = removeUnsync(body);
  let pos = 0;
  if (flags & 0x40) {
    // Skip the extended header
    pos = version === 4 ? syncsafe(body, 0) : ((body[0] << 24) | (body[1] << 16) | (body[2] << 8) | body[3]) + 4;
  }
  const short = version === 2;
  const head = short ? 6 : 10;
  while (pos + head <= body.length) {
    const id = ascii(body, pos, short ? 3 : 4);
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    const len = short
      ? (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5]
      : version === 4
        ? syncsafe(body, pos + 4)
        : ((body[pos + 4] << 24) | (body[pos + 5] << 16) | (body[pos + 6] << 8) | body[pos + 7]) >>> 0;
    let data = body.subarray(pos + head, pos + head + len);
    if (!short && version === 4 && body[pos + 9] & 0x02) data = removeUnsync(data);
    pos += head + len;
    if (len <= 0 || data.length < 1) continue;

    const field = ID3_FIELDS[id];
    if (field) {
      // v2.4 may hold several values split by zero bytes: keep the first
      const text = clean(decodeText(data.subarray(1, textEnd(data, 1, data[0])), data[0]));
      if (!text) continue;
      if (field === "bpm") tags.bpm ??= bpmOf(text);
      else if (!tags[field]) (tags as Record<string, unknown>)[field] = text;
    } else if ((id === "APIC" || id === "PIC") && !tags.picture) {
      const enc = data[0];
      let at: number;
      let mime: string;
      if (id === "PIC") {
        mime = `image/${ascii(data, 1, 3).toLowerCase()}`;
        at = 4;
      } else {
        const end = textEnd(data, 1, 0);
        mime = ascii(data, 1, end - 1);
        at = end + 1;
      }
      at += 1; // picture type
      at = textEnd(data, at, enc) + (enc === 1 || enc === 2 ? 2 : 1); // description
      tags.picture = pictureFile(data.subarray(at), mime);
    }
  }
  return tags;
}

/** ID3v1, the old 128-byte tag at the very end of an MP3 */
function parseId3v1(b: Uint8Array): SongTags {
  if (b.length < 128 || ascii(b, b.length - 128, 3) !== "TAG") return {};
  const t = b.subarray(b.length - 128);
  const read = (s: number, l: number) => clean(new TextDecoder("latin1").decode(t.subarray(s, s + l)));
  return { title: read(3, 30), artist: read(33, 30), album: read(63, 30) };
}

/* ------------------------------- WAV ------------------------------------ */

async function parseWav(file: File): Promise<SongTags> {
  const tags: SongTags = {};
  let pos = 12;
  for (let guard = 0; guard < 64 && pos + 8 <= file.size; guard++) {
    const h = await bytes(file, pos, pos + 8);
    const id = ascii(h, 0, 4);
    const len = h[4] | (h[5] << 8) | (h[6] << 16) | (h[7] << 24);
    if (len < 0) break;
    if ((id === "id3 " || id === "ID3 ") && len < MAX_TAG_BYTES) {
      Object.assign(tags, { ...parseId3(await bytes(file, pos + 8, pos + 8 + len)), ...tags });
    } else if (id === "LIST" && len < 1024 * 1024) {
      const list = await bytes(file, pos + 8, pos + 8 + len);
      if (ascii(list, 0, 4) === "INFO") {
        let p = 4;
        while (p + 8 <= list.length) {
          const sid = ascii(list, p, 4);
          const sl = list[p + 4] | (list[p + 5] << 8) | (list[p + 6] << 16) | (list[p + 7] << 24);
          const v = clean(new TextDecoder("utf-8").decode(list.subarray(p + 8, p + 8 + sl)));
          if (v) {
            if (sid === "INAM") tags.title ??= v;
            if (sid === "IART") tags.artist ??= v;
            if (sid === "IPRD") tags.album ??= v;
          }
          p += 8 + sl + (sl & 1);
        }
      }
    }
    pos += 8 + len + (len & 1);
  }
  return tags;
}

/* ------------------------------- FLAC ----------------------------------- */

async function parseFlac(file: File): Promise<SongTags> {
  const tags: SongTags = {};
  let pos = 4;
  for (let guard = 0; guard < 64 && pos + 4 <= file.size; guard++) {
    const h = await bytes(file, pos, pos + 4);
    const last = h[0] & 0x80;
    const type = h[0] & 0x7f;
    const len = (h[1] << 16) | (h[2] << 8) | h[3];
    if (type === 4 || (type === 6 && !tags.picture && len < MAX_TAG_BYTES)) {
      const b = await bytes(file, pos + 4, pos + 4 + len);
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      if (type === 4) {
        // Vorbis comments, little-endian lengths
        let p = 4 + dv.getUint32(0, true);
        const count = dv.getUint32(p, true);
        p += 4;
        for (let i = 0; i < count && p + 4 <= b.length; i++) {
          const l = dv.getUint32(p, true);
          const entry = new TextDecoder("utf-8").decode(b.subarray(p + 4, p + 4 + l));
          p += 4 + l;
          const eq = entry.indexOf("=");
          const k = entry.slice(0, eq).toUpperCase();
          const v = clean(entry.slice(eq + 1));
          if (!v) continue;
          if (k === "TITLE") tags.title ??= v;
          else if (k === "ARTIST") tags.artist ??= v;
          else if (k === "ALBUM") tags.album ??= v;
          else if (k === "BPM") tags.bpm ??= bpmOf(v);
          else if (k === "KEY" || k === "INITIALKEY") tags.key ??= v;
        }
      } else {
        // Picture block, big-endian lengths
        let p = 4;
        const ml = dv.getUint32(p);
        const mime = new TextDecoder("latin1").decode(b.subarray(p + 4, p + 4 + ml));
        p += 4 + ml;
        p += 4 + dv.getUint32(p); // description
        p += 16; // width, height, depth, colours
        const dl = dv.getUint32(p);
        tags.picture = pictureFile(b.subarray(p + 4, p + 4 + dl), mime);
      }
    }
    pos += 4 + len;
    if (last) break;
  }
  return tags;
}

/* ------------------------------- M4A ------------------------------------ */

async function findAtom(file: File, start: number, end: number, name: string) {
  let pos = start;
  for (let guard = 0; guard < 256 && pos + 8 <= end; guard++) {
    const h = await bytes(file, pos, pos + 16);
    let len = ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
    let head = 8;
    if (len === 1) {
      const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
      len = dv.getUint32(8) * 2 ** 32 + dv.getUint32(12);
      head = 16;
    } else if (len === 0) len = end - pos;
    if (len < head) return null;
    if (ascii(h, 4, 4) === name) return { start: pos + head, end: pos + len };
    pos += len;
  }
  return null;
}

async function parseM4a(file: File): Promise<SongTags> {
  const tags: SongTags = {};
  const moov = await findAtom(file, 0, file.size, "moov");
  if (!moov || moov.end - moov.start > MAX_TAG_BYTES) return tags;
  const udta = await findAtom(file, moov.start, moov.end, "udta");
  if (!udta) return tags;
  const meta = await findAtom(file, udta.start, udta.end, "meta");
  if (!meta) return tags;
  const ilst = await findAtom(file, meta.start + 4, meta.end, "ilst"); // meta has 4 bytes of flags
  if (!ilst) return tags;
  const b = await bytes(file, ilst.start, ilst.end);
  let p = 0;
  while (p + 8 <= b.length) {
    const len = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
    if (len < 8) break;
    const name = ascii(b, p + 4, 4);
    // Each item holds a "data" atom: size, "data", type (4), locale (4), value
    const d = p + 8;
    if (ascii(b, d + 4, 4) === "data") {
      const dl = ((b[d] << 24) | (b[d + 1] << 16) | (b[d + 2] << 8) | b[d + 3]) >>> 0;
      const kind = b[d + 11];
      const value = b.subarray(d + 16, d + dl);
      const text = () => clean(new TextDecoder("utf-8").decode(value));
      if (name === "\u00a9nam") tags.title ??= text();
      else if (name === "\u00a9ART" || name === "aART") tags.artist ??= text();
      else if (name === "\u00a9alb") tags.album ??= text();
      else if (name === "tmpo" && value.length >= 2) tags.bpm ??= bpmOf(String((value[0] << 8) | value[1]));
      else if (name === "covr" && !tags.picture) tags.picture = pictureFile(value, kind === 14 ? "image/png" : "image/jpeg");
    }
    p += len;
  }
  return tags;
}

/* ------------------------------------------------------------------------ */

export async function readSongTags(file: File): Promise<SongTags> {
  try {
    const head = await bytes(file, 0, 12);
    const magic = ascii(head, 0, 4);
    if (ascii(head, 0, 3) === "ID3") {
      const size = syncsafe(await bytes(file, 0, 10), 6) + 10;
      const tags = parseId3(await bytes(file, 0, Math.min(size, MAX_TAG_BYTES)));
      if (tags.title || tags.artist) return tags;
      return { ...parseId3v1(await bytes(file, file.size - 128, file.size)), ...tags };
    }
    if (magic === "RIFF" && ascii(head, 8, 4) === "WAVE") return await parseWav(file);
    if (magic === "fLaC") return await parseFlac(file);
    if (ascii(head, 4, 4) === "ftyp") return await parseM4a(file);
    // An MP3 with only the old tag at the end
    return parseId3v1(await bytes(file, Math.max(0, file.size - 128), file.size));
  } catch {
    return {};
  }
}
