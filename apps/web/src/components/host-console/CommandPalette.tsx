"use client";

import * as React from "react";
import { Search } from "lucide-react";

export interface Command {
  id: string;
  label: string;
  /** Short note on what it does */
  hint?: string;
  /** Its keyboard shortcut, shown on the right */
  keys?: string;
  group: string;
  disabled?: boolean;
  run: () => void;
}

/**
 * Ctrl/Cmd+K: type a few letters of any host action (or a waiting song's
 * name) and press Enter. Arrow keys move, Escape closes.
 */
export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}) {
  const [q, setQ] = React.useState("");
  const [at, setAt] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const before = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    before.current = document.activeElement as HTMLElement | null;
    setQ("");
    setAt(0);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      before.current?.focus?.();
    };
  }, [open]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = commands.filter(
    (c) => !c.disabled && words.every((w) => `${c.label} ${c.hint ?? ""} ${c.group}`.toLowerCase().includes(w)),
  );
  const pick = Math.min(at, Math.max(shown.length - 1, 0));

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${pick}"]`)?.scrollIntoView({ block: "nearest" });
  }, [pick]);

  if (!open) return null;

  const runAt = (i: number) => {
    const c = shown[i];
    if (!c) return;
    onClose();
    // Let the palette close (and focus return) before the action opens anything
    setTimeout(() => c.run(), 0);
  };

  let lastGroup = "";
  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 backdrop-blur-sm p-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Host commands"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((i) => Math.min(i + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            runAt(pick);
          } else if (e.key === "Tab") {
            e.preventDefault();
          }
        }}
      >
        <label className="flex items-center gap-3 border-b border-zinc-800 px-4">
          <Search className="h-4 w-4 text-zinc-400" aria-hidden />
          <span className="sr-only">Search host commands</span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            placeholder="Type a command or a song name…"
            role="combobox"
            aria-expanded="true"
            aria-controls="host-command-list"
            aria-activedescendant={shown[pick] ? `cmd-${shown[pick].id}` : undefined}
            className="h-14 flex-1 bg-transparent text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="rounded border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-400">Esc</kbd>
        </label>
        <ul id="host-command-list" ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-zinc-400">Nothing matches.</li>}
          {shown.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <React.Fragment key={c.id}>
                {header && (
                  <li role="presentation" className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    {header}
                  </li>
                )}
                <li
                  id={`cmd-${c.id}`}
                  role="option"
                  aria-selected={i === pick}
                  data-index={i}
                  onMouseMove={() => setAt(i)}
                  onClick={() => runAt(i)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ${
                    i === pick ? "bg-violet-600/25 text-white" : "text-zinc-200"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{c.label}</span>
                    {c.hint && <span className="block truncate text-xs text-zinc-400">{c.hint}</span>}
                  </span>
                  {c.keys && (
                    <kbd className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-300">{c.keys}</kbd>
                  )}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** True while the person is typing, or a dialog is open over the console */
function busyElsewhere(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  const tag = el?.tagName;
  if (el?.isContentEditable || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT" && (el as HTMLInputElement).type !== "range") return true;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

/**
 * Single-key host shortcuts (off while typing or with a dialog open), plus
 * Ctrl/Cmd+K, which always opens the palette.
 */
export function useHostShortcuts(keys: Record<string, (() => void) | undefined>, onPalette: () => void) {
  const ref = React.useRef(keys);
  ref.current = keys;
  const paletteRef = React.useRef(onPalette);
  paletteRef.current = onPalette;
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        paletteRef.current();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || busyElsewhere(e)) return;
      const plain = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const key = e.shiftKey && plain.startsWith("Arrow") ? `Shift+${plain}` : plain;
      // Space on a focused button presses it, and arrows move a focused slider
      const el = e.target as HTMLElement | null;
      if (key === "Space" && el?.closest?.("button, a, [role=switch], [role=option], [role=tab]")) return;
      if (plain.startsWith("Arrow") && (el?.tagName === "INPUT" || el?.closest?.("[role=listbox], [role=menu], [role=tablist]"))) return;
      const fn = ref.current[key];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** What shortcuts can ask of the player. "tenth3" jumps 30% into the song. */
export type PlayerCommand = "toggle" | "back10" | "forward10" | "back1" | "forward1" | "loop" | `tenth${number}`;

/** Window event the player listens to, so shortcuts can play or pause it */
export const PLAYER_COMMAND_EVENT = "thequeue:player-command";
export function playerCommand(cmd: PlayerCommand) {
  window.dispatchEvent(new CustomEvent(PLAYER_COMMAND_EVENT, { detail: cmd }));
}
