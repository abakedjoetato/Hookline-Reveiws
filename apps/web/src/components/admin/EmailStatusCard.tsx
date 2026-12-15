"use client";

import React from "react";
import { CheckCircle2, Loader2, Mail, Send, TriangleAlert } from "lucide-react";
import type { AdminEmailStatus } from "@platform/types";
import { api } from "@/lib/api";

/** Admin HQ: is email set up, and a button that sends a test email to you */
export function EmailStatusCard() {
  const [status, setStatus] = React.useState<AdminEmailStatus | null>(null);
  const [sending, setSending] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    api.admin
      .getEmailStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const test = async () => {
    setSending(true);
    setResult(null);
    try {
      const res = await api.admin.sendTestEmail();
      setResult({ ok: true, text: `Test email sent to ${res.sentTo}. If it doesn't arrive, check spam, then your mail provider's logs.` });
    } catch (e) {
      setResult({ ok: false, text: (e as { message?: string })?.message || "The test email couldn't be sent." });
    } finally {
      setSending(false);
    }
  };

  if (!status) return null;
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-3" aria-label="Email">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-zinc-800 flex items-center justify-center text-violet-300">
          <Mail className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-zinc-100">Email</h3>
          {status.configured ? (
            <p className="text-xs text-zinc-400 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Sending through <span className="text-zinc-200">{status.host}</span> as <span className="text-zinc-200">{status.from}</span>
            </p>
          ) : (
            <p className="text-xs text-amber-300 flex items-center gap-1.5">
              <TriangleAlert className="h-3.5 w-3.5" />
              Not set up: verification and password-reset emails can&apos;t be sent. Add the SMTP settings on Railway.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={test}
          disabled={sending || !status.configured}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Send me a test email
        </button>
      </div>
      {result && <p className={`text-xs ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>{result.text}</p>}
    </section>
  );
}
