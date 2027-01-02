"use client";

import * as React from "react";
import { useTheme } from "@/providers/ThemeProvider";
import { formatDuration } from "../useConsoleData";
import { MarkerLines, MarkerPins, type ReviewMarker } from "../ReviewMarkers";
import { waveBetween, type Waveform } from "./waveform";

export interface LoopRange {
  from: number;
  /** null while the host is still choosing where it ends */
  to: number | null;
}

interface TimelineProps {
  duration: number;
  /** React's copy of the time, a few times a second (text and screen readers) */
  position: number;
  /** The exact time right now, read on every drawn frame */
  getTime: () => number;
  playing: boolean;
  onSeek: (seconds: number) => void;
  wave: Waveform | null;
  waveLoading: boolean;
  markers: ReviewMarker[];
  loop: LoopRange | null;
  closeUp: boolean;
}

/** Seconds of the song the close-up shows from edge to edge */
const CLOSE_UP_SECONDS = 16;
const BAR = 3;
const GAP = 1;

interface Palette {
  bass: string;
  mid: string;
  treble: string;
  rest: string;
  head: string;
  text: string;
}

const shade = (p: Palette, bright: number) => (bright < 0.34 ? p.bass : bright < 0.67 ? p.mid : p.treble);

/** Sizes the canvas to its box and the screen, and hands back a clean one to draw on */
function prepare(canvas: HTMLCanvasElement | null) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return null;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return null;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/**
 * The song's timeline: the whole song as a waveform, and a close-up of the
 * seconds around the playhead for finding an exact spot.
 *
 * Everything on it (waveform, playhead, markers, loop, clicks) uses the same
 * left-to-right scale, so the song goes to the spot under the pointer. A drag
 * only previews; the song jumps once, when it's let go.
 */
export function Timeline({
  duration,
  position,
  getTime,
  playing,
  onSeek,
  wave,
  waveLoading,
  markers,
  loop,
  closeUp,
}: TimelineProps) {
  const { tokens } = useTheme();
  const palette = React.useMemo<Palette>(
    () => ({
      bass: tokens.primaryHoverColor,
      mid: tokens.primaryColor,
      treble: tokens.accentColor,
      rest: tokens.mutedTextColor,
      head: tokens.textColor,
      text: tokens.mutedTextColor,
    }),
    [tokens],
  );

  const wholeRef = React.useRef<HTMLDivElement>(null);
  const wholeCanvas = React.useRef<HTMLCanvasElement>(null);
  const closeRef = React.useRef<HTMLDivElement>(null);
  const closeCanvas = React.useRef<HTMLCanvasElement>(null);

  // Where a drag would land, before it's let go
  const [scrub, setScrub] = React.useState<number | null>(null);
  const scrubRef = React.useRef<number | null>(null);
  const moveScrub = (t: number | null) => {
    scrubRef.current = t;
    setScrub(t);
  };
  const [hover, setHover] = React.useState<number | null>(null);
  const clamp = React.useCallback((t: number) => Math.min(Math.max(t, 0), duration || 0), [duration]);

  const draw = React.useCallback(() => {
    const now = scrubRef.current ?? getTime();

    const whole = prepare(wholeCanvas.current);
    if (whole && duration > 0) {
      const { ctx, width, height } = whole;
      const headX = (now / duration) * width;
      if (loop) {
        const from = (loop.from / duration) * width;
        const to = loop.to === null ? headX : (loop.to / duration) * width;
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = palette.treble;
        ctx.fillRect(from, 0, Math.max(1, to - from), height);
      }
      const step = BAR + GAP;
      const perBar = (duration * step) / width;
      for (let x = 0, i = 0; x < width; x += step, i++) {
        const w = wave ? waveBetween(wave, i * perBar, (i + 1) * perBar) : null;
        // Without a waveform it's a plain, even bar
        const h = w ? Math.max(2, w.peak * (height - 4)) : 6;
        const played = x + BAR <= headX;
        ctx.globalAlpha = played ? 1 : w ? 0.38 : 0.25;
        ctx.fillStyle = w ? shade(palette, w.bright) : played ? palette.mid : palette.rest;
        const wide = w ? BAR : step;
        ctx.fillRect(x, (height - h) / 2, wide, h);
        // The bar the playhead is in fills as it goes
        if (!played && headX > x) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = w ? shade(palette, w.bright) : palette.mid;
          ctx.fillRect(x, (height - h) / 2, Math.min(wide, headX - x), h);
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.head;
      ctx.fillRect(Math.min(width - 2, Math.max(0, headX - 1)), 0, 2, height);
    }

    const close = closeUp && wave ? prepare(closeCanvas.current) : null;
    if (close && wave) {
      const { ctx, width, height } = close;
      const perSecond = width / CLOSE_UP_SECONDS;
      const floor = height - 14;
      const start = now - CLOSE_UP_SECONDS / 2;
      const xOf = (t: number) => (t - start) * perSecond;
      if (loop) {
        const to = loop.to ?? Math.max(now, loop.from);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = palette.treble;
        ctx.fillRect(xOf(loop.from), 0, Math.max(1, (to - loop.from) * perSecond), floor);
      }
      // Bars are tied to the song, not the screen, so they slide without flickering
      const step = BAR / perSecond;
      for (let i = Math.max(0, Math.floor(start / step)); i * step < Math.min(duration, start + CLOSE_UP_SECONDS); i++) {
        const t = i * step;
        const w = waveBetween(wave, t, t + step);
        const h = Math.max(1, w.peak * (floor - 2));
        ctx.globalAlpha = t < now ? 1 : 0.5;
        ctx.fillStyle = shade(palette, w.bright);
        ctx.fillRect(xOf(t), (floor - h) / 2, BAR - 0.75, h);
      }
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = palette.text;
      for (let t = Math.max(0, Math.ceil(start)); t <= Math.min(duration, start + CLOSE_UP_SECONDS); t++) {
        ctx.globalAlpha = 0.5;
        ctx.fillRect(xOf(t), floor, 1, t % 4 === 0 ? 4 : 2);
        // A label at the very edge would be cut in half
        if (t % 4 === 0 && xOf(t) > 14 && xOf(t) < width - 14) {
          ctx.globalAlpha = 1;
          ctx.fillText(t === 0 ? "0:00" : formatDuration(t), xOf(t), height - 1);
        }
      }
      for (const m of markers) {
        const x = xOf(m.at);
        if (x < 0 || x > width) continue;
        ctx.globalAlpha = 1;
        ctx.fillStyle = m.auto ? tokens.dangerColor : palette.head;
        ctx.fillRect(x - 1, 0, 2, floor);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.head;
      ctx.fillRect(width / 2 - 1, 0, 2, floor);
    }
  }, [getTime, duration, wave, loop, closeUp, palette, markers, tokens.dangerColor]);

  // Redraw whenever something on the timeline changes…
  React.useEffect(() => {
    draw();
  }, [draw, position, scrub]);
  // …when its width does (the columns can be dragged)…
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => draw());
    if (wholeRef.current) ro.observe(wholeRef.current);
    if (closeRef.current) ro.observe(closeRef.current);
    return () => ro.disconnect();
  }, [draw]);
  // …and on every frame while the song plays, unless less motion was asked for
  React.useEffect(() => {
    if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = requestAnimationFrame(function frame() {
      draw();
      raf = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  // ── The whole song: press to jump there, drag to look for a spot ────
  const timeAt = (clientX: number) => {
    const box = wholeRef.current!.getBoundingClientRect();
    return clamp(((clientX - box.left) / box.width) * duration);
  };
  const press = React.useRef<{ id: number; x: number; from: number; moved: boolean } | null>(null);
  const wholeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { id: e.pointerId, x: e.clientX, from: 0, moved: false };
    const t = timeAt(e.clientX);
    // A mouse press jumps at once. A finger might be starting to scroll the page, so it waits for the lift.
    if (e.pointerType === "mouse") onSeek(t);
    moveScrub(t);
  };
  const wholeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    const t = timeAt(e.clientX);
    if (e.pointerType === "mouse") setHover(t);
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (Math.abs(e.clientX - p.x) > 2) p.moved = true;
    if (p.moved) moveScrub(t);
  };
  const wholeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (p.moved || e.pointerType !== "mouse") onSeek(timeAt(e.clientX));
    moveScrub(null);
  };
  /** The page took the touch over to scroll: leave the song where it was */
  const cancel = () => {
    press.current = null;
    moveScrub(null);
  };

  // ── The close-up: pull the song under the playhead, or press a spot ─
  const closeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { id: e.pointerId, x: e.clientX, from: getTime(), moved: false };
  };
  const closeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    if (!p.moved && Math.abs(dx) <= 3) return;
    p.moved = true;
    moveScrub(clamp(p.from - (dx / e.currentTarget.clientWidth) * CLOSE_UP_SECONDS));
  };
  const closeUpEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (p.moved) {
      if (scrubRef.current !== null) onSeek(scrubRef.current);
    } else {
      const box = e.currentTarget.getBoundingClientRect();
      const off = (e.clientX - box.left) / box.width - 0.5;
      onSeek(clamp(getTime() + off * CLOSE_UP_SECONDS));
    }
    moveScrub(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !duration) return;
    const by = e.shiftKey ? 1 : 10;
    const now = getTime();
    const to: Record<string, number> = {
      ArrowLeft: now - by,
      ArrowDown: now - by,
      ArrowRight: now + by,
      ArrowUp: now + by,
      PageDown: now - 30,
      PageUp: now + 30,
      Home: 0,
      End: duration - 1,
    };
    if (!(e.key in to)) return;
    e.preventDefault();
    // The console's own arrow shortcuts would jump a second time
    e.stopPropagation();
    onSeek(clamp(to[e.key]));
  };

  const shown = scrub ?? hover;
  const over = shown === null ? null : markers.find((m) => Math.abs(m.at - shown) < Math.max(0.5, duration / 200));
  const at = scrub ?? position;

  return (
    <div className="w-full">
      <MarkerPins markers={markers} duration={duration} onJump={onSeek} />
      <div
        ref={wholeRef}
        role="slider"
        tabIndex={0}
        aria-label="Song position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={`${at < 1 ? "0:00" : formatDuration(at)} of ${formatDuration(duration)}`}
        onPointerDown={wholeDown}
        onPointerMove={wholeMove}
        onPointerUp={wholeUp}
        onPointerCancel={cancel}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
        className="relative h-14 w-full cursor-pointer touch-pan-y select-none rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-400"
      >
        <canvas ref={wholeCanvas} aria-hidden="true" className={`absolute inset-0 h-full w-full ${waveLoading ? "animate-pulse motion-reduce:animate-none" : ""}`} />
        <MarkerLines markers={markers} duration={duration} />
        {shown !== null && duration > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-20 w-px bg-zinc-50/70"
            style={{ left: `${(shown / duration) * 100}%` }}
          >
            <span
              className="absolute bottom-full mb-1 max-w-56 truncate whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-semibold tabular-nums text-zinc-100 shadow-lg"
              // Slides along with the pointer but never leaves the player
              style={{ transform: `translateX(-${(shown / duration) * 100}%)` }}
            >
              {shown < 1 ? "0:00" : formatDuration(shown)}
              {over?.auto && over.label ? ` ${over.label}` : ""}
            </span>
          </div>
        )}
      </div>
      {closeUp && wave && (
        <div
          ref={closeRef}
          aria-hidden="true"
          title="Close-up: drag it, or press a spot"
          onPointerDown={closeDown}
          onPointerMove={closeMove}
          onPointerUp={closeUpEnd}
          onPointerCancel={cancel}
          className="relative mt-2 h-12 w-full cursor-grab touch-pan-y select-none overflow-hidden rounded-md bg-zinc-900/70 active:cursor-grabbing"
        >
          <canvas ref={closeCanvas} className="absolute inset-0 h-full w-full" />
        </div>
      )}
    </div>
  );
}
