import * as React from "react";

/** Shown while a slower page loads: bouncing equalizer bars. */
export default function LoadingPage() {
  return (
    <div className="qt-delayed-fade flex-1 flex flex-col items-center justify-center gap-4 min-h-[50vh]" role="status">
      <div className="qt-eq flex items-end gap-1.5 h-9" aria-hidden>
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">Loading</p>
    </div>
  );
}
