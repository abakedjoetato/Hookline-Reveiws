"use client";

import * as React from "react";

const BARS = 18;

/**
 * An event's poster: the host's own upload, or a built-in design made from
 * the event's name, the host's photo and the site's theme colours.
 */
export function EventPoster({
  posterUrl,
  title,
  hostName,
  photoUrl,
  startsAt,
  timeZone,
  className = "",
}: {
  posterUrl?: string | null;
  title?: string | null;
  hostName: string;
  photoUrl?: string | null;
  /** ISO start time; leave out while a host is still picking a date */
  startsAt?: string | null;
  /** Zone the date is shown in (the viewer's) */
  timeZone?: string;
  className?: string;
}) {
  const start = startsAt ? new Date(startsAt) : null;
  const opts = timeZone ? { timeZone } : {};
  const month = start?.toLocaleDateString(undefined, {
    ...opts,
    month: "short",
  });
  const day = start?.toLocaleDateString(undefined, { ...opts, day: "numeric" });
  const weekday = start?.toLocaleDateString(undefined, {
    ...opts,
    weekday: "short",
  });
  const name = title?.trim() || `${hostName} live`;

  if (posterUrl) {
    return (
      <div
        className={`qt-poster relative overflow-hidden rounded-2xl bg-zinc-900 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={posterUrl}
          alt={`Poster for ${name}`}
          className="absolute inset-0 h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={`${name}, an event with ${hostName}`}
      className={`qt-poster qt-poster-default relative overflow-hidden rounded-2xl isolate ${className}`}
    >
      {/* Host photo, blown up and blurred, as the backdrop */}
      {photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-2xl"
        />
      )}
      <div
        aria-hidden="true"
        className="qt-poster-glow absolute inset-0 -z-10"
      />
      <div
        aria-hidden="true"
        className="qt-poster-grid absolute inset-0 -z-10"
      />

      <div className="flex h-full flex-col p-[7%]">
        <div className="flex items-start justify-between gap-2">
          <span className="rounded-full border border-white/25 bg-black/30 px-2.5 py-1 text-[0.6rem] font-bold uppercase tracking-[0.3em] text-white/90 backdrop-blur">
            Event
          </span>
          {start && (
            <span className="flex flex-col items-center rounded-xl border border-white/20 bg-black/35 px-2.5 py-1.5 leading-none text-white backdrop-blur">
              <span className="text-[0.6rem] font-bold uppercase tracking-widest text-white/70">
                {month}
              </span>
              <span className="font-display text-2xl font-black tabular-nums">
                {day}
              </span>
              <span className="text-[0.55rem] font-semibold uppercase tracking-widest text-white/60">
                {weekday}
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-1 items-center justify-center py-3">
          <div className="qt-poster-photo relative aspect-square w-[46%] rounded-full p-[3px]">
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoUrl}
                alt=""
                className="h-full w-full rounded-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center rounded-full bg-black/40 font-display text-4xl font-black text-white">
                {hostName.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
        </div>

        <div
          aria-hidden="true"
          className="qt-poster-bars mb-3 flex h-6 items-end gap-[3px]"
        >
          {Array.from({ length: BARS }, (_, i) => (
            <i
              key={i}
              style={{
                height: `${30 + ((i * 37) % 70)}%`,
                animationDelay: `${-(i * 0.13).toFixed(2)}s`,
              }}
            />
          ))}
        </div>
        <p className="font-display text-[clamp(1.1rem,6cqw,2rem)] font-black uppercase leading-[0.95] tracking-tight text-white drop-shadow-lg line-clamp-3">
          {name}
        </p>
        <p className="mt-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-white/70 truncate">
          with {hostName}
        </p>
      </div>
    </div>
  );
}
