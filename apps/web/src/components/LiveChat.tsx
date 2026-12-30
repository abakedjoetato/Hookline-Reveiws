"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Loader2, MessageCircle, MoreHorizontal, Send, Trash2, X } from "lucide-react";
import type { LiveChatMessage, LiveChatState } from "@platform/types";
import { api } from "@/lib/api";
import { CHAT_EVENT } from "@/hooks/useLiveSocket";
import { imageUrlForKey } from "@/components/ImageUpload";
import { useConfirm } from "@/providers/ConfirmProvider";

/**
 * Live chat for lives the host streams on TheQueue. Sits on the station page
 * and in the host console; the Pop out button opens it in its own small
 * window (like a docked chat in OBS), which is optional.
 */
export function LiveChat({
  sessionId,
  slug,
  popout = false,
  fill = false,
  className = "",
}: {
  /** Fills its container (the host console's side panel), keeping the Pop out button */
  fill?: boolean;
  sessionId: string;
  slug: string;
  /** Shown in its own window: fills it, no Pop out button */
  popout?: boolean;
  className?: string;
}) {
  const [state, setState] = React.useState<LiveChatState | null>(null);
  const [messages, setMessages] = React.useState<LiveChatMessage[]>([]);
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [menuFor, setMenuFor] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const stickRef = React.useRef(true);
  const ask = useConfirm();

  const load = React.useCallback(async () => {
    try {
      const s = await api.liveSessions.getChat(sessionId);
      setState(s);
      setMessages(s.messages);
    } catch {
      // Keep what's on screen
    }
  }, [sessionId]);

  React.useEffect(() => {
    void load();
    // A safety check in case a message was missed
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  React.useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ sessionId: string; type: string; payload: any }>).detail;
      if (!d || d.sessionId !== sessionId) return;
      if (d.type === "chat.message") {
        const m = d.payload as LiveChatMessage;
        setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m].slice(-200)));
      } else if (d.type === "chat.deleted") {
        const ids = new Set<string>(d.payload?.ids ?? []);
        setMessages((list) => list.filter((m) => !ids.has(m.id)));
      } else if (d.type === "chat.cleared") {
        setMessages([]);
      }
    };
    window.addEventListener(CHAT_EVENT, on);
    return () => window.removeEventListener(CHAT_EVENT, on);
  }, [sessionId]);

  // Stay at the newest message, unless the reader scrolled up
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setError(null);
    try {
      const m = await api.liveSessions.sendChat(sessionId, t);
      setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m].slice(-200)));
      setText("");
      stickRef.current = true;
    } catch (err: any) {
      setError(err?.message || "Couldn't send");
    } finally {
      setSending(false);
    }
  };

  const remove = async (m: LiveChatMessage) => {
    setMenuFor(null);
    setMessages((list) => list.filter((x) => x.id !== m.id));
    await api.liveSessions.deleteChat(sessionId, m.id).catch(() => load());
  };
  const timeout = async (m: LiveChatMessage, minutes: number) => {
    setMenuFor(null);
    const ok = await ask({
      title: `Time out ${m.name}?`,
      body: `They can't chat for ${minutes} minutes, and their messages are taken down.`,
      confirmLabel: `Time out ${minutes} min`,
      danger: true,
    });
    if (!ok) return;
    await api.liveSessions.timeoutChat(sessionId, m.userId, minutes).catch((e: any) => setError(e?.message || "Couldn't time out"));
  };
  const clearAll = async () => {
    const ok = await ask({ title: "Clear the chat?", body: "Every message is taken down for everyone.", confirmLabel: "Clear chat", danger: true });
    if (!ok) return;
    setMessages([]);
    await api.liveSessions.clearChat(sessionId).catch(() => load());
  };

  if (!state) {
    return popout ? (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      </div>
    ) : null;
  }
  if (!state.enabled) {
    return popout ? <p className="p-6 text-center text-sm text-zinc-400">This live doesn&apos;t have chat.</p> : null;
  }

  return (
    <section
      aria-label="Live chat"
      className={`flex flex-col overflow-hidden ${popout || fill ? "h-full" : "h-[28rem] rounded-2xl border border-zinc-800 bg-zinc-900/60"} ${className}`}
    >
      <header className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
        <MessageCircle className="h-4 w-4 text-violet-300" />
        <h2 className="flex-1 text-sm font-bold text-zinc-100">Live chat</h2>
        {state.canModerate && messages.length > 0 && (
          <button
            type="button"
            onClick={clearAll}
            className="h-7 rounded-md px-2 text-[11px] font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            Clear
          </button>
        )}
        {!popout && (
          <button
            type="button"
            onClick={() => window.open(`/chat/${slug}`, `thequeue-chat-${slug}`, "popup,width=400,height=680")}
            title="Open the chat in its own window"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-700 px-2 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800"
          >
            <ExternalLink className="h-3 w-3" /> Pop out
          </button>
        )}
      </header>

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="flex-1 space-y-1 overflow-y-auto px-3 py-2"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">{state.open ? "Say hi to start the chat." : "The chat opens when the live starts."}</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="group relative flex items-start gap-2 rounded-lg px-1 py-1 hover:bg-white/5">
              <Avatar m={m} />
              <p className="min-w-0 flex-1 break-words text-sm leading-snug text-zinc-200">
                <span className={`mr-1.5 font-bold ${m.role === "host" ? "text-rose-300" : m.role === "mod" ? "text-emerald-300" : "text-violet-200"}`}>
                  {m.name}
                </span>
                {m.role !== "viewer" && (
                  <span
                    className={`mr-1.5 rounded px-1 py-px text-[9px] font-black uppercase tracking-wide ${
                      m.role === "host" ? "bg-rose-500/20 text-rose-200" : "bg-emerald-500/20 text-emerald-200"
                    }`}
                  >
                    {m.role === "host" ? "Host" : "Mod"}
                  </span>
                )}
                {m.text}
              </p>
              {state.canModerate && m.role !== "host" && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label={`Actions for ${m.name}'s message`}
                    onClick={() => setMenuFor((id) => (id === m.id ? null : m.id))}
                    className="rounded p-0.5 text-zinc-500 opacity-60 hover:bg-zinc-800 hover:text-zinc-200 group-hover:opacity-100"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {menuFor === m.id && (
                    <div className="absolute right-0 top-6 z-10 w-44 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-xs shadow-xl">
                      <button type="button" onClick={() => remove(m)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-zinc-200 hover:bg-zinc-800">
                        <Trash2 className="h-3.5 w-3.5" /> Delete message
                      </button>
                      <button type="button" onClick={() => timeout(m, 10)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-zinc-200 hover:bg-zinc-800">
                        <X className="h-3.5 w-3.5" /> Time out 10 minutes
                      </button>
                      <button type="button" onClick={() => timeout(m, 60)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-rose-300 hover:bg-zinc-800">
                        <X className="h-3.5 w-3.5" /> Time out 1 hour
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="border-t border-zinc-800 p-2">
        {!state.open ? (
          <p className="px-1 py-1 text-xs text-zinc-500">Chat is closed: the live has ended.</p>
        ) : !state.signedIn ? (
          <p className="px-1 py-1 text-xs text-zinc-400">
            <Link href={`/login?redirect=${encodeURIComponent(popout ? `/chat/${slug}` : `/${slug}`)}`} className="font-semibold text-violet-300 underline">
              Sign in
            </Link>{" "}
            to chat.
          </p>
        ) : (
          <form onSubmit={send} className="flex items-center gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={300}
              placeholder="Send a message"
              aria-label="Chat message"
              className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-40"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        )}
        {error && <p className="px-1 pt-1 text-xs text-rose-400">{error}</p>}
      </div>
    </section>
  );
}

function Avatar({ m }: { m: LiveChatMessage }) {
  const src = imageUrlForKey(m.imageKey);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="mt-0.5 h-6 w-6 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-700 text-[11px] font-bold text-white">
      {m.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
