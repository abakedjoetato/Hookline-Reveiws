"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CalendarClock, Radio, ListMusic, Play, CheckCircle2, SkipForward } from "lucide-react";
import type { NotificationsResponse } from "@platform/types";
import { api } from "@/lib/api";

// Song alerts (up next, playing) are only useful within a song or two
const POLL_MS = 20_000;

const KIND_LOOK: Record<string, { icon: React.ElementType; tone: string }> = {
  WENT_LIVE: { icon: Radio, tone: "bg-rose-500/15 text-rose-300" },
  SCHEDULE_REMINDER: { icon: CalendarClock, tone: "bg-violet-500/15 text-violet-300" },
  SONG_UP_NEXT: { icon: ListMusic, tone: "bg-amber-500/15 text-amber-300" },
  SONG_PLAYING: { icon: Play, tone: "bg-emerald-500/15 text-emerald-300" },
  SONG_PLAYED: { icon: CheckCircle2, tone: "bg-sky-500/15 text-sky-300" },
  SONG_SKIPPED: { icon: SkipForward, tone: "bg-zinc-500/15 text-zinc-300" },
};

function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** Bell in the top bar: hosts you follow going live, schedule reminders, and alerts about your songs */
export function NotificationBell() {
  const router = useRouter();
  const [data, setData] = React.useState<NotificationsResponse | null>(null);
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);

  const load = React.useCallback(() => {
    api.me.notifications().then(setData).catch(() => {});
  }, []);

  React.useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  React.useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const unread = data?.unread ?? 0;
  const openItem = async (id: string, url: string) => {
    setOpen(false);
    await api.me.readNotifications(id).catch(() => {});
    load();
    router.push(url);
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border glass-blur z-50">
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => api.me.readNotifications().then(load).catch(() => {})}
                className="text-[11px] font-semibold text-violet-300 hover:text-violet-200"
              >
                Mark all read
              </button>
            )}
          </div>
          {!data || data.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-zinc-500">
              Nothing yet. Follow a host to hear when they go live, and you'll hear here when your song is up next.
            </p>
          ) : (
            <ul className="max-h-96 overflow-y-auto divide-y divide-zinc-800/60">
              {data.items.map((n) => {
                const look = KIND_LOOK[n.kind] ?? KIND_LOOK.SCHEDULE_REMINDER!;
                const Icon = look.icon;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n.id, n.url)}
                      className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-zinc-800/60 ${n.read ? "" : "bg-violet-500/[0.06]"}`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${look.tone}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${n.read ? "text-zinc-300" : "font-bold text-zinc-100"}`}>{n.title}</span>
                        <span className="block text-xs text-zinc-400 truncate">{n.body}</span>
                        <span className="block text-[11px] text-zinc-500 mt-0.5">{ago(n.createdAt)}</span>
                      </span>
                      {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-violet-400" aria-label="New" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Link
            href="/following"
            onClick={() => setOpen(false)}
            className="block border-t border-zinc-800 px-4 py-2.5 text-center text-xs font-semibold text-zinc-300 hover:bg-zinc-800/60"
          >
            Hosts you follow
          </Link>
        </div>
      )}
    </div>
  );
}
