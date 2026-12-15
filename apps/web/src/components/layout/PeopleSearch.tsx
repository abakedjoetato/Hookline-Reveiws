"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Music2, Radio, Search, X } from "lucide-react";
import type { PeopleSearchResult } from "@platform/types";
import { api } from "@/lib/api";

/**
 * Search for people by name, @username or artist name. Suggestions drop down
 * as you type; pick one (click, or arrow keys + Enter) to open their profile.
 */
export function PeopleSearch({ autoFocus = false, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PeopleSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ask the server a moment after typing stops; ignore answers to older searches
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let stale = false;
    const t = setTimeout(() => {
      api.profiles
        .searchPeople(q)
        .then((r) => {
          if (stale) return;
          setFailed(false);
          setResults(r);
          setActive(r.length ? 0 : -1);
        })
        .catch(() => {
          if (stale) return;
          setFailed(true);
          setResults([]);
        })
        .finally(() => !stale && setLoading(false));
    }, 180);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);

  // Close when clicking anywhere else
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const go = (r: PeopleSearchResult) => {
    setOpen(false);
    setQuery("");
    setResults([]);
    inputRef.current?.blur();
    onDone?.();
    router.push(`/profile/${encodeURIComponent(r.username)}`);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (results.length ? (i + 1) % results.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : -1));
    } else if (e.key === "Enter") {
      const pick = results[active] ?? results[0];
      if (pick) {
        e.preventDefault();
        go(pick);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      if (!query) onDone?.();
    }
  };

  const q = query.trim();
  const showList = open && q.length > 0;

  return (
    <div ref={boxRef} className="relative w-full">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search people"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search people and artists"
          autoComplete="off"
          spellCheck={false}
          className="h-9 w-full rounded-full border border-zinc-800 bg-zinc-900/80 pl-9 pr-9 text-sm text-zinc-100 placeholder-zinc-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/40 [&::-webkit-search-cancel-button]:hidden"
        />
        {loading ? (
          <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-zinc-500" aria-hidden />
        ) : query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-500 hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {showList && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 sm:min-w-[20rem]">
          {results.length > 0 ? (
            <ul id={listId} role="listbox" aria-label="People" className="max-h-[22rem] overflow-y-auto py-1">
              {results.map((r, i) => (
                <li
                  key={r.username}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault(); // keep focus so the click lands
                    go(r);
                  }}
                  className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === active ? "bg-zinc-800/80" : ""}`}
                >
                  <span className="relative h-9 w-9 shrink-0">
                    <Avatar url={r.avatarUrl} name={r.displayName || r.username} />
                    {r.host?.isLive && (
                      <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-zinc-950 bg-red-500" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-zinc-100">{r.displayName || r.username}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      @{r.username}
                      {r.artistNames.length > 0 && (
                        <span className="text-zinc-400">
                          {" · "}
                          <Music2 className="inline h-3 w-3 -mt-0.5" aria-hidden /> {r.artistNames.join(", ")}
                        </span>
                      )}
                    </span>
                  </span>
                  {r.host &&
                    (r.host.isLive ? (
                      <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-300">
                        Live
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        <Radio className="h-3 w-3" aria-hidden /> Host
                      </span>
                    ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-zinc-500">{loading ? "Searching…" : failed ? "Search isn't working right now. Please try again in a moment." : `No one found for “${q}”`}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Profile picture, or their first initial when there's none or it won't load */
function Avatar({ url, name }: { url: string | null; name: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (url && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" onError={() => setBroken(true)} className="h-9 w-9 rounded-full object-cover border border-zinc-800" />
    );
  }
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-600/25 text-sm font-bold text-violet-200">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
