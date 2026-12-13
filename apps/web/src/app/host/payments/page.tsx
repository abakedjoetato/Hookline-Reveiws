"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { HostEarningsSummary, HostPaymentsOverview, HostPaymentsPeriod } from "@platform/types";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@platform/ui";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CircleDollarSign,
  ExternalLink,
  Heart,
  Inbox,
  Loader2,
  Radio,
  Wallet,
  Zap,
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { api } from "@/lib/api";
import { formatUsd } from "@/lib/money";

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";
  } catch {
    return "America/New_York";
  }
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDuration(startIso: string, endIso: string | null) {
  if (!endIso) return "In progress";
  const minutes = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return formatDate(iso);
}

type PeriodKey = "allTime" | "thisYear" | "thisMonth";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Accordion({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-semibold text-zinc-100"
      >
        {title}
        <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-4 pb-4 text-sm text-zinc-400 leading-relaxed space-y-2">{children}</div>}
    </div>
  );
}

function StatusRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
      ) : (
        <CircleAlert className="h-4 w-4 text-amber-400" />
      )}
      <span className={ok ? "text-zinc-200" : "text-zinc-400"}>{label}</span>
    </li>
  );
}

export default function HostPaymentsPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [data, setData] = React.useState<HostPaymentsOverview | null>(null);
  const [earnings, setEarnings] = React.useState<HostEarningsSummary | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [period, setPeriod] = React.useState<PeriodKey>("allTime");
  const [isOpeningStripe, setIsOpeningStripe] = React.useState(false);
  const [stripeError, setStripeError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const tz = browserTimeZone();
      const [overview, summary] = await Promise.all([api.host.getPayments(tz), api.host.getEarnings(tz)]);
      setData(overview);
      setEarnings(summary);
    } catch (err: any) {
      if (err?.status === 403 || err?.status === 404) {
        router.push("/host/onboarding");
        return;
      }
      setError(err?.message || "Could not load your payments");
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      router.push("/login?redirect=/host/payments");
      return;
    }
    load();
  }, [authLoading, isAuthenticated, load, router]);

  const openStripe = async () => {
    setIsOpeningStripe(true);
    setStripeError(null);
    // Open the tab synchronously so pop-up blockers allow it, then point it at Stripe
    const tab = window.open("about:blank", "_blank");
    try {
      const { url } = await api.host.getStripeDashboardLink();
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch (err: any) {
      tab?.close();
      setStripeError(err?.message || "Could not open Stripe");
    } finally {
      setIsOpeningStripe(false);
    }
  };

  if (authLoading || (isLoading && !data)) return <LoadingState message="Loading your payments..." />;
  if (error) return <ErrorState message={error} retry={load} />;
  if (!data || !earnings) return null;

  const p: HostPaymentsPeriod = data.periods[period];
  const now = new Date();
  const periodLabel: Record<PeriodKey, string> = {
    allTime: "All time",
    thisYear: String(now.getFullYear()),
    thisMonth: now.toLocaleDateString(undefined, { month: "long" }),
  };
  const fee = data.platformFeePercent;

  return (
    <div className="space-y-8 pb-16">
      <div className="space-y-1 border-b border-zinc-800 pb-6">
        <Link href="/host/studio" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to studio
        </Link>
        <h1 className="text-2xl sm:text-3xl font-black text-zinc-50 flex items-center gap-2.5">
          <Wallet className="h-7 w-7 text-emerald-400" /> Income &amp; payments
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400 max-w-xl">
          Tips and paid priority submissions, after the {fee}% platform fee and any refunds. All amounts in USD.
        </p>
      </div>

      {/* Period switch */}
      <div role="tablist" aria-label="Period" className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/60 p-1">
        {(["allTime", "thisYear", "thisMonth"] as PeriodKey[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={period === k}
            onClick={() => setPeriod(k)}
            className={`h-9 px-4 rounded-lg text-sm font-semibold transition-colors ${
              period === k ? "bg-zinc-100 text-zinc-900" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {k === "allTime" ? "All time" : k === "thisYear" ? "This year" : "This month"}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5 space-y-2 border-emerald-800/50 bg-emerald-950/20 sm:col-span-2 lg:col-span-1">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-300">
            <CircleDollarSign className="h-3.5 w-3.5" /> Total net earnings
          </p>
          <p className="text-3xl font-black text-zinc-50 tabular-nums">{formatUsd(p.totalNetCents)}</p>
          <p className="text-xs text-zinc-500">{periodLabel[period]} · tips + priority</p>
        </Card>
        <Card className="p-5 space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
            <Heart className="h-3.5 w-3.5 text-rose-400" /> Tips earned
          </p>
          <p className="text-3xl font-black text-zinc-50 tabular-nums">{formatUsd(p.tips.netCents)}</p>
          <p className="text-xs text-zinc-500">{plural(p.tips.count, "tip")} · after {fee}% fee</p>
        </Card>
        <Card className="p-5 space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
            <Zap className="h-3.5 w-3.5 text-amber-400" /> Priority income
          </p>
          <p className="text-3xl font-black text-zinc-50 tabular-nums">{formatUsd(p.priority.netCents)}</p>
          <p className="text-xs text-zinc-500">{plural(p.priority.count, "paid submission")} · after {fee}% fee</p>
        </Card>
        <Card className="p-5 space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
            <Inbox className="h-3.5 w-3.5 text-violet-400" /> Submissions
          </p>
          <p className="text-3xl font-black text-zinc-50 tabular-nums">{p.submissions}</p>
          <p className="text-xs text-zinc-500">
            {p.priority.count} paid · {Math.max(0, p.submissions - p.priority.count)} free
          </p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-start">
        {/* Recent tips */}
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
            <Heart className="h-4 w-4 text-rose-400" /> Recent tips
          </h2>
          {data.recentTips.length === 0 ? (
            <EmptyState
              title="No tips yet"
              description="Viewers can tip you from your station page any time, live or not."
            />
          ) : (
            <Card className="p-0 divide-y divide-zinc-800 overflow-hidden">
              {data.recentTips.map((t) => (
                <div key={t.id} className="flex items-start gap-3 px-4 py-3.5">
                  <span className="mt-0.5 h-9 w-9 shrink-0 rounded-full bg-rose-500/15 text-rose-300 flex items-center justify-center text-sm font-black">
                    {t.tipperName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-semibold text-zinc-100 truncate">{t.tipperName}</p>
                      <p className="text-sm font-black text-emerald-400 tabular-nums shrink-0">
                        {formatUsd(t.amountCents)}
                      </p>
                    </div>
                    {t.message && <p className="mt-0.5 text-sm text-zinc-300 break-words">&ldquo;{t.message}&rdquo;</p>}
                    <p className="mt-1 text-[11px] text-zinc-500">
                      {timeAgo(t.createdAt)} · you get {formatUsd(t.netCents)}
                      {t.refunded && <span className="text-amber-400"> · refunded</span>}
                    </p>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </section>

        {/* Stripe + help */}
        <section className="space-y-4">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-zinc-100">Stripe payments</h2>
              {data.stripe.onboardingComplete ? (
                <Badge variant="success">Active</Badge>
              ) : (
                <Badge variant="warning">Action needed</Badge>
              )}
            </div>
            {data.stripe.connected ? (
              <>
                <ul className="space-y-2">
                  <StatusRow ok={data.stripe.onboardingComplete} label="Onboarding complete" />
                  <StatusRow ok={data.stripe.payoutsEnabled} label="Payouts enabled" />
                  <StatusRow ok={data.stripe.chargesEnabled} label="Charges enabled" />
                </ul>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-zinc-500">Country</dt>
                    <dd className="text-zinc-200">{data.stripe.country ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Account type</dt>
                    <dd className="text-zinc-200">{data.stripe.accountType ?? "—"}</dd>
                  </div>
                </dl>
                <button
                  type="button"
                  onClick={openStripe}
                  disabled={isOpeningStripe}
                  className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg bg-zinc-100 text-zinc-900 text-sm font-bold hover:bg-white disabled:opacity-60"
                >
                  {isOpeningStripe ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                  Open Stripe dashboard
                </button>
                <p className="text-[11px] text-zinc-500 text-center">Balances, payouts, bank details and tax forms</p>
                {stripeError && <p className="text-xs text-red-400">{stripeError}</p>}
              </>
            ) : (
              <p className="text-sm text-zinc-400">
                Connect Stripe from{" "}
                <Link href="/host/onboarding" className="text-violet-400 hover:underline">
                  host setup
                </Link>{" "}
                to take tips and paid submissions.
              </p>
            )}
          </Card>

          <Accordion title="How payments work">
            <p>
              Tips and paid priority submissions are paid on Stripe&apos;s checkout page and go straight to your Stripe
              account. TheQueue keeps a {fee}% platform fee, which also covers Stripe&apos;s processing fees.
            </p>
            <p>
              Tips are separate from submissions: anyone can tip you from your station page, live or not. Signed-in
              viewers show by name; everyone else shows as &ldquo;A Fan&rdquo;.
            </p>
            <p>If a payment is refunded, your share of it comes off your totals here.</p>
          </Accordion>
          <Accordion title="When do I get paid?">
            <p>Stripe pays your balance out to your bank on your Stripe payout schedule (often every 2 business days).</p>
            <p>
              A brand-new Stripe account&apos;s first payout is usually held for about 7 days. This is a standard
              Stripe safety check and applies once; later payouts follow your normal schedule.
            </p>
            <p>You can see upcoming payouts and change your schedule in the Stripe dashboard.</p>
          </Accordion>
        </section>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-zinc-100">Priority income by year</h2>
        {earnings.yearly.length === 0 ? (
          <EmptyState
            title="No priority income yet"
            description="Income appears here once artists pay for priority spots during your broadcasts."
          />
        ) : (
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  <TableHead className="text-right">Paid submissions</TableHead>
                  <TableHead className="text-right">Paid by artists</TableHead>
                  <TableHead className="text-right">Your income</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {earnings.yearly.map((y) => (
                  <TableRow key={y.year}>
                    <TableCell className="font-semibold">{y.year}</TableCell>
                    <TableCell className="text-right tabular-nums">{y.paidSubmissions}</TableCell>
                    <TableCell className="text-right tabular-nums text-zinc-400">{formatUsd(y.grossCents)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold text-emerald-400">
                      {formatUsd(y.netHostCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-zinc-100">Priority income by broadcast</h2>
        {earnings.perLive.length === 0 ? (
          <EmptyState title="No broadcasts yet" description="Go live from your studio to start taking submissions." />
        ) : (
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Broadcast</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Length</TableHead>
                  <TableHead className="text-right">Paid submissions</TableHead>
                  <TableHead className="text-right">Your income</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {earnings.perLive.map((l) => (
                  <TableRow key={l.liveSessionId}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {l.status === "LIVE" || l.status === "PAUSED" ? (
                          <Badge variant="danger" className="gap-1 text-[10px]">
                            <Radio className="h-3 w-3" /> LIVE
                          </Badge>
                        ) : null}
                        <span className="font-medium text-zinc-100">{l.liveTitle}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-zinc-400 whitespace-nowrap">{formatDate(l.startedAt)}</TableCell>
                    <TableCell className="text-zinc-400 whitespace-nowrap">{formatDuration(l.startedAt, l.endedAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.paidSubmissions}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold text-emerald-400">
                      {formatUsd(l.netHostCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
        <p className="text-[11px] text-zinc-500">Years follow your local time zone ({earnings.timeZone}).</p>
      </section>
    </div>
  );
}
