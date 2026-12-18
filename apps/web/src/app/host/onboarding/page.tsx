"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/providers/AuthProvider";
import { api } from "@/lib/api";
import {
  HostOnboardingStatus,
  HostApplicationSummary,
  StreamingPlatform,
  HostApplicationStatus,
  Role,
} from "@platform/types";
import { Button, Card, Badge } from "@platform/ui";
import {
  Sparkles,
  Radio,
  CheckCircle2,
  AlertCircle,
  Clock,
  ExternalLink,
  DollarSign,
  Loader2,
  Check,
  Pencil,
  RotateCcw,
  History,
} from "lucide-react";
import { TERMS_METADATA } from "@platform/config";

/** Plain-language label, explanation and colour for each application status. */
const STATUS_INFO: Record<
  string,
  { label: string; detail: (manual: boolean) => string; tone: "pending" | "action" | "good" | "bad" | "neutral" }
> = {
  [HostApplicationStatus.SUBMITTED]: {
    label: "Waiting for review",
    detail: (manual) =>
      manual
        ? "We have your application. An admin will look at it soon. You can still edit it while you wait."
        : "We have your application. It's approved automatically once your Stripe payouts are set up.",
    tone: "pending",
  },
  [HostApplicationStatus.UNDER_REVIEW]: {
    label: "Being reviewed",
    detail: () => "An admin is looking at your application now. You can still edit it.",
    tone: "pending",
  },
  [HostApplicationStatus.MORE_INFORMATION_REQUIRED]: {
    label: "More information needed",
    detail: () => "An admin asked for more details. Edit your application and save it to send it back for review.",
    tone: "action",
  },
  [HostApplicationStatus.PAYMENT_VERIFICATION_REQUIRED]: {
    label: "Payout check needed",
    detail: () => "Finish setting up Stripe payouts below so your application can be approved.",
    tone: "action",
  },
  [HostApplicationStatus.APPROVED]: {
    label: "Approved",
    detail: () => "You're an approved broadcaster. Change your station details in the Host Studio.",
    tone: "good",
  },
  [HostApplicationStatus.REJECTED]: {
    label: "Not approved",
    detail: () => "This application wasn't approved. You can update your details and apply again.",
    tone: "bad",
  },
  [HostApplicationStatus.SUSPENDED]: {
    label: "Hosting suspended",
    detail: () => "Your hosting is paused by an admin. Contact support if you think this is a mistake.",
    tone: "bad",
  },
  [HostApplicationStatus.REVOKED]: {
    label: "Hosting removed",
    detail: () => "Your hosting access was removed by an admin. Contact support if you have questions.",
    tone: "bad",
  },
  [HostApplicationStatus.WITHDRAWN]: {
    label: "Withdrawn",
    detail: () => "This application was withdrawn. You can apply again at any time.",
    tone: "neutral",
  },
};

const TONE_CLASSES = {
  pending: { box: "border-violet-800/70 bg-violet-950/25", pill: "bg-violet-600/20 text-violet-300 border-violet-500/40", dot: "bg-violet-400" },
  action: { box: "border-amber-800/70 bg-amber-950/25", pill: "bg-amber-600/20 text-amber-300 border-amber-500/40", dot: "bg-amber-400" },
  good: { box: "border-emerald-800/70 bg-emerald-950/25", pill: "bg-emerald-600/20 text-emerald-300 border-emerald-500/40", dot: "bg-emerald-400" },
  bad: { box: "border-red-800/70 bg-red-950/25", pill: "bg-red-600/20 text-red-300 border-red-500/40", dot: "bg-red-400" },
  neutral: { box: "border-zinc-800 bg-zinc-900/40", pill: "bg-zinc-800 text-zinc-300 border-zinc-700", dot: "bg-zinc-400" },
} as const;

function statusInfo(status?: string | null) {
  return (
    (status && STATUS_INFO[status]) || {
      label: "Not sent yet",
      detail: () => "Fill in the form below to apply.",
      tone: "neutral" as const,
    }
  );
}

export default function HostOnboardingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading: authLoading, refreshAuth } = useAuth();

  const [statusData, setStatusData] = React.useState<HostOnboardingStatus | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isConnectingStripe, setIsConnectingStripe] = React.useState(false);
  const [isVerifyingStripe, setIsVerifyingStripe] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  // Application Form State
  const [publicHostName, setPublicHostName] = React.useState("");
  const [primaryPlatform, setPrimaryPlatform] = React.useState<StreamingPlatform>(
    StreamingPlatform.TWITCH,
  );
  const [profileUrl, setProfileUrl] = React.useState("");
  const [country, setCountry] = React.useState("United States");
  const [biography, setBiography] = React.useState("");
  const [acceptedGenres, setAcceptedGenres] = React.useState("");
  const [exampleLinks, setExampleLinks] = React.useState("");
  const [acceptHostTerms, setAcceptHostTerms] = React.useState(false);

  // Editing a pending application, or starting a new one after a rejection.
  const [isEditing, setIsEditing] = React.useState(false);
  const [isReapplying, setIsReapplying] = React.useState(false);
  const [isSavingEdit, setIsSavingEdit] = React.useState(false);
  const formRef = React.useRef<HTMLDivElement>(null);

  const fillForm = (app: HostApplicationSummary | null) => {
    if (app) {
      setPublicHostName(app.publicHostName || "");
      setPrimaryPlatform(app.primaryStreamingPlatform || StreamingPlatform.TWITCH);
      setProfileUrl(app.primaryStreamingProfileUrl || "");
      setCountry(app.country || "United States");
      setBiography(app.biography || "");
      setAcceptedGenres(app.acceptedGenres || "");
      setExampleLinks(app.exampleLivestreamLinks || "");
    } else if (user?.displayName) {
      setPublicHostName(user.displayName);
    }
  };

  const loadStatus = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.host.getOnboardingStatus();
      setStatusData(data);
      fillForm(data.application);
    } catch (err: any) {
      setError(err?.message || "Failed to load broadcaster onboarding status");
    } finally {
      setIsLoading(false);
    }
  };

  React.useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push("/login?redirect=/host/onboarding");
      return;
    }

    if (isAuthenticated) {
      loadStatus();
    }
  }, [isAuthenticated, authLoading]);

  // Returning from Stripe onboarding: re-check the account with Stripe.
  // "refresh" means the onboarding link expired; send them back to Stripe.
  React.useEffect(() => {
    const result = searchParams.get("stripe_connect");
    if (result === "return") {
      handleVerifyStripe();
    } else if (result === "refresh") {
      handleConnectStripe();
    }
  }, [searchParams]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicHostName.trim()) {
      setError("Broadcaster name is required");
      return;
    }
    if (!profileUrl.trim()) {
      setError("Channel / Profile URL is required");
      return;
    }
    if (!acceptHostTerms) {
      setError(
        "You must agree to the Terms of Service and Broadcaster Responsibilities before applying.",
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await api.host.apply({
        publicHostName: publicHostName.trim(),
        primaryStreamingPlatform: primaryPlatform,
        primaryStreamingProfileUrl: profileUrl.trim(),
        country: country.trim(),
        biography: biography.trim() || undefined,
        acceptedGenres: acceptedGenres.trim() || undefined,
        exampleLivestreamLinks: exampleLinks.trim() || undefined,
        acceptHostTerms: true,
        termsVersion: TERMS_METADATA.version,
      });

      setSuccessMessage("Broadcaster application submitted successfully!");
      setIsReapplying(false);
      setAcceptHostTerms(false);
      await loadStatus();
      await refreshAuth();
    } catch (err: any) {
      setError(err?.message || "Failed to submit application");
    } finally {
      setIsSubmitting(false);
    }
  };

  const scrollToForm = () => {
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const startEditing = () => {
    setError(null);
    setSuccessMessage(null);
    setIsEditing(true);
    scrollToForm();
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setIsReapplying(false);
    setError(null);
    fillForm(statusData?.application ?? null);
  };

  const startReapplying = () => {
    setError(null);
    setSuccessMessage(null);
    setAcceptHostTerms(false);
    setIsReapplying(true);
    scrollToForm();
  };

  const handleSaveEdit = async () => {
    if (!publicHostName.trim()) {
      setError("Broadcaster name is required");
      return;
    }
    if (!profileUrl.trim()) {
      setError("Channel / Profile URL is required");
      return;
    }
    setIsSavingEdit(true);
    setError(null);
    try {
      const data = await api.host.updateApplication({
        publicHostName: publicHostName.trim(),
        primaryStreamingPlatform: primaryPlatform,
        primaryStreamingProfileUrl: profileUrl.trim(),
        country: country.trim(),
        biography: biography.trim() || undefined,
        acceptedGenres: acceptedGenres.trim() || undefined,
        exampleLivestreamLinks: exampleLinks.trim() || undefined,
      });
      setStatusData(data);
      fillForm(data.application);
      setIsEditing(false);
      setSuccessMessage("Your application changes are saved.");
      await refreshAuth();
    } catch (err: any) {
      setError(err?.message || "Couldn't save your changes");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConnectStripe = async () => {
    setIsConnectingStripe(true);
    setError(null);
    try {
      const res = await api.host.createStripeConnectLink();
      if (res.accountLinkUrl) {
        window.location.href = res.accountLinkUrl;
      }
    } catch (err: any) {
      setError(err?.message || "Failed to initiate Stripe Connect onboarding");
      setIsConnectingStripe(false);
    }
  };

  const handleVerifyStripe = async () => {
    setIsVerifyingStripe(true);
    setError(null);
    try {
      const status = await api.host.syncStripeStatus();
      if (status.isComplete) {
        setSuccessMessage("Stripe account connected. You can receive payouts.");
      } else if (status.connected) {
        setError("Stripe still needs a few details. Click Connect with Stripe to finish.");
      }
      await loadStatus();
      await refreshAuth();
    } catch (err: any) {
      setError(err?.message || "Could not check your Stripe account");
    } finally {
      setIsVerifyingStripe(false);
    }
  };

  if (authLoading || isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-4">
        <Loader2 className="h-10 w-10 animate-spin text-violet-500" />
        <p className="text-sm text-zinc-400">Loading broadcaster onboarding...</p>
      </div>
    );
  }

  const isApproved = statusData?.isApproved || user?.roles?.includes(Role.HOST);
  const isStripeComplete = statusData?.stripeChargesEnabled && statusData?.stripePayoutsEnabled;
  const hasApp = Boolean(statusData?.hasApplication);
  const appStatus = statusData?.application?.status;
  const canEdit = Boolean(statusData?.canEditApplication);
  const canReapply = Boolean(statusData?.canReapply);
  const formLocked = hasApp && !isEditing && !isReapplying;
  const showApplyButton = !hasApp || isReapplying;
  const info = statusInfo(appStatus);
  const tone = TONE_CLASSES[info.tone];
  const history = statusData?.history ?? [];

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-16">
      {/* Header */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Badge variant="info" className="gap-1.5 text-xs font-semibold">
            <Radio className="h-3.5 w-3.5" /> Broadcaster Program
          </Badge>
          {isApproved && (
            <Badge variant="success" className="gap-1.5 text-xs font-semibold">
              <CheckCircle2 className="h-3.5 w-3.5" /> Approved Broadcaster
            </Badge>
          )}
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-zinc-50 tracking-tight">
          Broadcaster & Station Onboarding
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl">
          Host live music review sessions, receive queue submissions from artists, and monetize priority fast-track tiers with Stripe Connect payouts.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-3 p-4 bg-red-950/60 border border-red-800/80 rounded-xl text-red-200 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-red-100">Action Required</p>
            <p className="text-xs text-red-300 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-3 p-4 bg-emerald-950/60 border border-emerald-800/80 rounded-xl text-emerald-200 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-emerald-100">Success</p>
            <p className="text-xs text-emerald-300 mt-0.5">{successMessage}</p>
          </div>
        </div>
      )}

      {/* Your application: status, history and edit */}
      {hasApp && !isApproved && (
        <Card className={`p-6 sm:p-8 space-y-5 border ${tone.box}`} data-testid="host-application-status">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-mono font-bold text-zinc-400 uppercase tracking-wider">Your application</p>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-bold text-zinc-50">
                  {statusData?.application?.publicHostName}
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold ${tone.pill}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                  {info.label}
                </span>
              </div>
              <p className="text-sm text-zinc-300 max-w-2xl">
                {info.detail(Boolean(statusData?.requireManualHostApproval))}
              </p>
              {appStatus === HostApplicationStatus.REJECTED && statusData?.application?.userFacingRejectionReason && (
                <p className="text-sm text-red-300">
                  <span className="font-semibold text-red-200">Reason:</span>{" "}
                  {statusData.application.userFacingRejectionReason}
                </p>
              )}
              <p className="text-xs text-zinc-500">
                Sent {new Date(statusData!.application!.submittedAt).toLocaleDateString()}
                {statusData?.application?.lastEditedAt &&
                  ` · Last edited ${new Date(statusData.application.lastEditedAt).toLocaleString()}`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canEdit && !isEditing && (
                <Button variant="primary" size="md" onClick={startEditing} className="gap-2 min-h-[44px]">
                  <Pencil className="h-4 w-4" /> Edit application
                </Button>
              )}
              {canReapply && !isReapplying && (
                <Button variant="primary" size="md" onClick={startReapplying} className="gap-2 min-h-[44px]">
                  <RotateCcw className="h-4 w-4" /> Apply again
                </Button>
              )}
            </div>
          </div>

          {history.length > 0 && (
            <div className="pt-4 border-t border-zinc-800/80 space-y-3">
              <p className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" /> History
              </p>
              <ol className="space-y-2.5">
                {history.map((h, i) => (
                  <li key={`${h.at}-${i}`} className="flex items-start gap-3 text-xs">
                    <span
                      className={`mt-1 h-2 w-2 rounded-full shrink-0 ${
                        i === 0 ? tone.dot : "bg-zinc-600"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-zinc-200 font-medium">
                        {h.kind === "EDITED"
                          ? "You edited your application"
                          : h.status === HostApplicationStatus.SUBMITTED && i === history.length - 1
                            ? "Application sent"
                            : statusInfo(h.status).label}
                      </p>
                      {h.note && <p className="text-zinc-400 mt-0.5">{h.note}</p>}
                    </div>
                    <span className="text-zinc-500 shrink-0">{new Date(h.at).toLocaleString()}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Card>
      )}

      {/* Step Tracker Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Step 1 */}
        <div
          className={`p-4 rounded-xl border transition-all ${
            hasApp
              ? "border-emerald-800/60 bg-emerald-950/20 text-zinc-200"
              : "border-violet-800/60 bg-violet-950/20 text-zinc-200"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-zinc-400">STEP 1</span>
            {hasApp ? (
              <span className="h-6 w-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold">
                ✓
              </span>
            ) : (
              <span className="h-6 w-6 rounded-full bg-violet-600 text-white flex items-center justify-center text-xs font-bold">
                1
              </span>
            )}
          </div>
          <p className="font-bold text-sm text-zinc-100 mt-2">Station Profile</p>
          <p className="text-xs text-zinc-400 mt-1">
            {hasApp ? "Application Submitted" : "Submit host details & streaming channel"}
          </p>
        </div>

        {/* Step 2 */}
        <div
          className={`p-4 rounded-xl border transition-all ${
            isStripeComplete
              ? "border-emerald-800/60 bg-emerald-950/20 text-zinc-200"
              : hasApp
                ? "border-violet-800/60 bg-violet-950/20 text-zinc-200"
                : "border-zinc-800 bg-zinc-900/40 text-zinc-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-zinc-400">STEP 2</span>
            {isStripeComplete ? (
              <span className="h-6 w-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold">
                ✓
              </span>
            ) : (
              <span className="h-6 w-6 rounded-full bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-bold">
                2
              </span>
            )}
          </div>
          <p className="font-bold text-sm text-zinc-100 mt-2">Stripe Connect</p>
          <p className="text-xs text-zinc-400 mt-1">
            {isStripeComplete ? "Payouts Enabled & Verified" : "Connect payout account for queue tier revenue"}
          </p>
        </div>

        {/* Step 3 */}
        <div
          className={`p-4 rounded-xl border transition-all ${
            isApproved
              ? "border-emerald-800/60 bg-emerald-950/20 text-zinc-200"
              : "border-zinc-800 bg-zinc-900/40 text-zinc-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-zinc-400">STEP 3</span>
            {isApproved ? (
              <span className="h-6 w-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold">
                ✓
              </span>
            ) : (
              <span className="h-6 w-6 rounded-full bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-bold">
                3
              </span>
            )}
          </div>
          <p className="font-bold text-sm text-zinc-100 mt-2">Station Activation</p>
          <p className="text-xs text-zinc-400 mt-1">
            {isApproved
              ? "Station Live & Ready"
              : statusData?.requireManualHostApproval
                ? "Pending Administrator Review"
                : "Auto-approves once Stripe is connected"}
          </p>
        </div>
      </div>

      {/* Main Section Based on State */}
      {isApproved ? (
        <Card className="border-emerald-800/80 bg-gradient-to-b from-emerald-950/30 to-zinc-900 p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-zinc-50">
                You are an Approved Broadcaster!
              </h2>
              <p className="text-xs sm:text-sm text-emerald-300">
                Your broadcaster studio and station vanity URL are ready to go live.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs text-zinc-400">Station Vanity URL:</span>
              <Link
                href={`/${statusData?.station?.slug || statusData?.application?.stationSlug || "station"}`}
                className="text-xs font-mono font-bold text-violet-400 hover:text-violet-300 flex items-center gap-1"
              >
                /{statusData?.station?.slug || statusData?.application?.stationSlug || "station"}
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs text-zinc-400">Station Name:</span>
              <span className="text-xs font-bold text-zinc-200">
                {statusData?.station?.stationName || statusData?.application?.publicHostName}
              </span>
            </div>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs text-zinc-400">Payout Status:</span>
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                <Check className="h-3 w-3" /> Stripe Active
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap pt-2">
            <Link href="/host/studio">
              <Button variant="primary" size="lg" className="gap-2 shadow-lg min-h-[44px]">
                <Radio className="h-4 w-4" /> Enter Broadcaster Studio
              </Button>
            </Link>
            <Link href={`/${statusData?.station?.slug || statusData?.application?.stationSlug || "station"}`}>
              <Button variant="outline" size="lg" className="gap-2 min-h-[44px]">
                <ExternalLink className="h-4 w-4" /> View Public Station Page
              </Button>
            </Link>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Section 1: Broadcaster Profile Form */}
          <div ref={formRef} className="scroll-mt-24">
          <Card
            className={`p-6 sm:p-8 space-y-6 ${isEditing || isReapplying ? "border-violet-600/70" : "border-zinc-800"}`}
          >
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-violet-600/20 border border-violet-500/30 text-violet-400 flex items-center justify-center font-bold text-sm">
                1
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-zinc-50">
                  Broadcaster Application & Channel Info
                </h2>
                <p className="text-xs text-zinc-400">
                  {isEditing
                    ? "Change anything below, then save. Your place in the review list stays the same."
                    : isReapplying
                      ? "Update your details and send a new application."
                      : "Tell us about your streaming presence and broadcaster name."}
                </p>
              </div>
              {canEdit && !isEditing && (
                <Button variant="outline" size="sm" onClick={startEditing} className="ml-auto gap-1.5 min-h-[36px]">
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
              )}
            </div>

            <form onSubmit={handleApply} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">
                    Public Host / Station Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled={formLocked}
                    value={publicHostName}
                    onChange={(e) => setPublicHostName(e.target.value)}
                    placeholder="e.g. DJ Pulse, Beats By Nova"
                    className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">
                    Country of Broadcast <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled={formLocked}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="e.g. United States, United Kingdom, Canada"
                    className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">
                    Primary Streaming Platform <span className="text-red-400">*</span>
                  </label>
                  <select
                    disabled={formLocked}
                    value={primaryPlatform}
                    onChange={(e) => setPrimaryPlatform(e.target.value as StreamingPlatform)}
                    className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500 disabled:opacity-60 cursor-pointer"
                  >
                    <option value={StreamingPlatform.TWITCH}>Twitch</option>
                    <option value={StreamingPlatform.YOUTUBE}>YouTube</option>
                    <option value={StreamingPlatform.KICK}>Kick</option>
                    <option value={StreamingPlatform.TIKTOK}>TikTok</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">
                    Primary Channel / Profile URL <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="url"
                    required
                    disabled={formLocked}
                    value={profileUrl}
                    onChange={(e) => setProfileUrl(e.target.value)}
                    placeholder="https://twitch.tv/yourchannel"
                    className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  Host Biography & Station Description
                </label>
                <textarea
                  rows={3}
                  disabled={formLocked}
                  value={biography}
                  onChange={(e) => setBiography(e.target.value)}
                  placeholder="Share a short bio, your music background, and what kind of music you review..."
                  className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 disabled:opacity-60 resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  Accepted Music Genres / Content Guidelines
                </label>
                <input
                  type="text"
                  disabled={formLocked}
                  value={acceptedGenres}
                  onChange={(e) => setAcceptedGenres(e.target.value)}
                  placeholder="e.g. Hip-Hop, R&B, EDM, Indie Rock"
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500 disabled:opacity-60"
                />
              </div>

              {isEditing && (
                <div className="pt-2 flex items-center gap-3 flex-wrap">
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={handleSaveEdit}
                    disabled={isSavingEdit}
                    className="gap-2 min-h-[44px]"
                  >
                    {isSavingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    Save changes
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={cancelEditing}
                    disabled={isSavingEdit}
                    className="min-h-[44px]"
                  >
                    Cancel
                  </Button>
                </div>
              )}

              {showApplyButton && (
                <div className="pt-2 space-y-4">
                  <div className="p-3 rounded-lg bg-zinc-900/80 border border-zinc-800">
                    <label
                      htmlFor="host-accept-terms"
                      className="flex items-start gap-2.5 cursor-pointer text-xs text-zinc-400 select-none group"
                    >
                      <input
                        type="checkbox"
                        id="host-accept-terms"
                        checked={acceptHostTerms}
                        onChange={(e) => setAcceptHostTerms(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-violet-600 focus:ring-violet-500 focus:ring-offset-zinc-900 transition-colors cursor-pointer"
                        required
                      />
                      <span className="leading-relaxed">
                        I agree to the{" "}
                        <Link
                          href="/terms#section-5"
                          target="_blank"
                          className="font-medium text-violet-400 hover:text-violet-300 underline"
                        >
                          Terms of Service & Broadcaster Responsibilities
                        </Link>
                        . I acknowledge that I am an independent host, responsible for complying with the policies of my streaming platform, managing my live queue fairly, and maintaining broadcaster conduct standards.
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={isSubmitting || !acceptHostTerms}
                    className="gap-2 min-h-[44px]"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Submitting...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" /> Submit Application
                      </>
                    )}
                  </Button>
                  {isReapplying && (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      onClick={cancelEditing}
                      disabled={isSubmitting}
                      className="min-h-[44px]"
                    >
                      Cancel
                    </Button>
                  )}
                  </div>
                </div>
              )}
            </form>
          </Card>
          </div>

          {/* Section 2: Stripe Connect Payout Setup */}
          <Card className="border-zinc-800 p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center font-bold text-sm">
                2
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-zinc-50 flex items-center gap-2">
                  Stripe Connect Payout Setup
                  {isStripeComplete && (
                    <Badge variant="success" className="text-[10px]">
                      Connected & Ready
                    </Badge>
                  )}
                </h2>
                <p className="text-xs text-zinc-400">
                  Connect your bank or debit card to receive payouts from song priority tier upgrades.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Stripe Account:</span>
                <span className="font-mono font-semibold text-zinc-300">
                  {statusData?.stripeAccountId || "Not connected"}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Charges & Payouts:</span>
                <span
                  className={`font-semibold flex items-center gap-1 ${
                    isStripeComplete ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {isStripeComplete ? (
                    <>
                      <Check className="h-3 w-3" /> Enabled
                    </>
                  ) : (
                    "Verification Required"
                  )}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {!isStripeComplete ? (
                <>
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={handleConnectStripe}
                    disabled={isConnectingStripe}
                    className="gap-2 bg-indigo-600 hover:bg-indigo-500 text-white min-h-[44px]"
                  >
                    {isConnectingStripe ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <DollarSign className="h-4 w-4" />
                    )}
                    Connect with Stripe
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleVerifyStripe}
                    disabled={isVerifyingStripe}
                    className="gap-2 min-h-[44px]"
                  >
                    {isVerifyingStripe ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    Refresh Stripe status
                  </Button>
                </>
              ) : (
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                  <CheckCircle2 className="h-4 w-4" /> Payout connection verified. You are eligible for broadcaster approval.
                </div>
              )}
            </div>
          </Card>

          {/* Section 3: Review & Approval Status */}
          <Card className="border-zinc-800 p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-zinc-800 text-zinc-300 flex items-center justify-center font-bold text-sm">
                3
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-zinc-50">
                  Application Status & Review
                </h2>
                <p className="text-xs text-zinc-400">
                  System approval criteria and broadcast activation status.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Application State:</span>
                <span className="font-bold text-violet-400">{info.label}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Review Policy:</span>
                <span className="font-semibold text-zinc-300">
                  {statusData?.requireManualHostApproval
                    ? "Manual Administrator Approval Required"
                    : "Automatic Instant Approval (upon Stripe connection)"}
                </span>
              </div>

              {appStatus === HostApplicationStatus.REJECTED && (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-800 text-xs text-red-300 mt-2">
                  <p className="font-bold text-red-200">Rejection Notice:</p>
                  <p className="mt-0.5">
                    {statusData?.application?.userFacingRejectionReason ||
                      "Application did not meet broadcast requirements at this time."}
                  </p>
                </div>
              )}
            </div>

            {hasApp && !isApproved && canEdit && (
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Clock className="h-4 w-4 text-amber-400" />
                {statusData?.requireManualHostApproval
                  ? "Your application is currently under review by platform administrators. You will receive an approval confirmation shortly."
                  : !isStripeComplete
                    ? "Complete Stripe Connect setup in Step 2 to automatically activate your station."
                    : "Processing activation..."}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
