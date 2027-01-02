"use client";

import * as React from "react";
import { exactSeekCopy } from "@platform/validation";
import { canDrawWaveform, readWaveform, type Waveform } from "./waveform";

export interface LocalSong {
  key: string | null;
  /** The song held on this device: jumps are instant, and exact in every browser */
  url: string | null;
  wave: Waveform | null;
  /** "loading" until the waveform is ready; "off" when it can't be drawn */
  status: "loading" | "ready" | "off";
}

const NONE: LocalSong = { key: null, url: null, wave: null, status: "off" };

/**
 * Downloads the loaded song once, next to the copy that's already streaming.
 * Playing never waits for it: when it arrives, the player jumps inside it
 * instead of asking the storage for a new piece of the file on every click.
 */
export function useLocalSong(key: string | null, link: string | null): LocalSong {
  const [song, setSong] = React.useState<LocalSong>(NONE);
  const job = React.useRef<{ key: string; failed: boolean; cancel: () => void } | null>(null);

  React.useEffect(() => {
    // A fresh link to a song that's here, or on its way, changes nothing
    if (key && link && job.current?.key === key && !job.current.failed) return;
    job.current?.cancel();
    job.current = null;
    if (!key || !link) {
      setSong(NONE);
      return;
    }
    const abort = new AbortController();
    let gone = false;
    const mine = {
      key,
      failed: false,
      cancel: () => {
        gone = true;
        abort.abort();
      },
    };
    job.current = mine;
    setSong({ key, url: null, wave: null, status: "loading" });
    void (async () => {
      try {
        // no-store: a copy the audio element cached has no cross-site header and would be refused
        const res = await fetch(link, { signal: abort.signal, cache: "no-store", credentials: "omit" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const bytes = await res.arrayBuffer();
        if (gone) return;
        let exact: ReturnType<typeof exactSeekCopy> = null;
        try {
          exact = exactSeekCopy(new Uint8Array(bytes));
        } catch {
          /* an odd file: the plain copy still works */
        }
        const type = exact ? "audio/mp4" : res.headers.get("content-type") || "audio/mpeg";
        const url = URL.createObjectURL(new Blob([exact ?? bytes], { type }));
        const draw = canDrawWaveform(bytes.byteLength);
        setSong({ key, url, wave: null, status: draw ? "loading" : "off" });
        if (!draw) return;
        const wave = await readWaveform(bytes, () => gone).catch(() => null);
        if (!gone) setSong({ key, url, wave, status: wave ? "ready" : "off" });
      } catch {
        // The song still plays and seeks from its link, with a plain bar
        mine.failed = true;
        if (!gone) setSong({ key, url: null, wave: null, status: "off" });
      }
    })();
  }, [key, link]);
  React.useEffect(
    () => () => {
      job.current?.cancel();
      job.current = null;
    },
    [],
  );

  // Let go of the last song's copy once the player has moved on from it
  const url = song.url;
  React.useEffect(() => {
    if (!url) return;
    return () => {
      setTimeout(() => URL.revokeObjectURL(url), 5_000);
    };
  }, [url]);

  return song.key === key ? song : NONE;
}
