"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { api } from "@/lib/api";
import { CheckCircle2, AlertCircle, ArrowRight, ShieldCheck, Mail, Send } from "lucide-react";

/** The link in the email carries ?token=…; people can also paste the whole link here. */
function tokenFrom(input: string): string {
  const text = input.trim();
  try {
    const t = new URL(text).searchParams.get("token");
    if (t) return t;
  } catch {
    /* not a link: treat it as the token itself */
  }
  return text;
}

export default function VerifyEmailPage() {
  const searchParams = useSearchParams();
  const tokenParam = searchParams.get("token") || "";

  const { verifyEmail, user, refreshUser } = useAuth();
  const [pasted, setPasted] = useState("");
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const tried = useRef(false);

  useEffect(() => {
    if (tokenParam && !tried.current) {
      tried.current = true;
      void handleVerify(tokenParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenParam]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleVerify = async (raw: string) => {
    const code = tokenFrom(raw);
    if (!code) {
      setError("Paste the link from the email first.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await verifyEmail(code);
      if (res.success) {
        setVerified(true);
        void refreshUser();
      } else {
        setError(res.message || "That link has expired or was already used. Send yourself a new one below.");
      }
    } catch {
      setError("That link has expired or was already used. Send yourself a new one below.");
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setError(null);
    setSent(null);
    setSending(true);
    try {
      const res = await api.auth.resendVerification();
      setSent(res.message || "A new verification link is on its way. Check your inbox and spam folder.");
      setCooldown(60);
    } catch (e) {
      setError((e as { message?: string })?.message || "We couldn't send the email right now. Please try again later.");
    } finally {
      setSending(false);
    }
  };

  const done = verified || user?.emailVerified;

  return (
    <div className="flex-1 flex flex-col justify-center items-center py-12 px-4 sm:px-6">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex h-12 w-12 rounded-2xl bg-zinc-800 border border-zinc-700 items-center justify-center text-violet-400 mb-2">
            <Mail className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Verify your email</h1>
          {!done && (
            <p className="text-sm text-zinc-400">
              {user ? (
                <>
                  We sent a link to <span className="font-semibold text-zinc-200">{user.email}</span>. Open the email and click the
                  link to verify.
                </>
              ) : (
                <>Open the email we sent you and click the link to verify.</>
              )}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 backdrop-blur-xl p-6 sm:p-8 shadow-xl">
          {done ? (
            <div className="text-center space-y-4 py-2">
              <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
              <div>
                <h3 className="text-base font-bold text-zinc-100">Your email is verified</h3>
                <p className="text-xs text-zinc-400 mt-1">You&apos;re all set to send songs to live streams.</p>
              </div>
              <div className="pt-2">
                <Link
                  href="/library"
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shadow-md shadow-violet-600/30 transition-all"
                >
                  Go to my music
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          ) : loading && tokenParam ? (
            <p className="py-6 text-center text-sm text-zinc-400">Verifying…</p>
          ) : (
            <div className="space-y-5">
              {user && (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-400">
                    Didn&apos;t get it? Check your spam folder, or send yourself a new link. Only the newest link works.
                  </p>
                  <button
                    type="button"
                    id="resend-verification"
                    onClick={resend}
                    disabled={sending || cooldown > 0}
                    className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white shadow-md shadow-violet-600/30 flex items-center justify-center gap-2 transition-all"
                  >
                    <Send className="h-4 w-4" />
                    {sending ? "Sending…" : cooldown > 0 ? `Sent. You can send another in ${cooldown}s` : "Send a new link"}
                  </button>
                </div>
              )}

              <div className="space-y-1.5 border-t border-zinc-800 pt-4">
                <label htmlFor="verify-token" className="text-xs font-semibold text-zinc-300 block">
                  Link not opening? Paste it here
                </label>
                <input
                  type="text"
                  id="verify-token"
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder="https://thequeue.live/verify-email?token=…"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-violet-500/50 focus:border-violet-500 transition-colors"
                />
                <button
                  type="button"
                  id="verify-submit-button"
                  onClick={() => handleVerify(pasted)}
                  disabled={loading || !pasted.trim()}
                  className="w-full mt-2 py-2.5 px-4 rounded-xl font-semibold text-sm border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 flex items-center justify-center gap-2 transition-all"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {loading ? "Verifying…" : "Verify"}
                </button>
              </div>

              {sent && (
                <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs font-medium flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{sent}</span>
                </div>
              )}
              {error && (
                <div role="alert" className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-medium flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {!user && (
                <p className="text-center text-xs text-zinc-500">
                  Need a new link?{" "}
                  <Link href="/login?redirect=/verify-email" className="text-violet-400 underline">
                    Sign in
                  </Link>{" "}
                  and send one from here.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
