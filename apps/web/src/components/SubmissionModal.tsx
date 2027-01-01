"use client";

import * as React from "react";
import { ArtistLinkField } from "./ArtistLinkField";
import { ArtistLinkChip } from "./MusicLink";
import { Dialog, Button, Badge } from "@platform/ui";
import {
  SubmissionEligibilityResponse,
  TierEligibilityInfo,
  TrackSummary,
  ArtistIdentitySummary,
  MyQueuePosition,
  UpgradeOptions,
} from "@platform/types";
import Link from "next/link";
import {
  Sparkles,
  Music,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Loader2,
  Info,
  Plus,
} from "lucide-react";
import { api } from "../lib/api";
import { TrackItem } from "./TrackItem";
import { TrackUploader } from "./TrackUploader";
import { NO_SLOTS, PrioritySlotsPicker, type SlotPick } from "./PrioritySlotsPicker";
import { detectArtistLinkPlatform } from "@platform/validation";
import { goToCheckout } from "@/lib/checkout";
import { SaleTag } from "@/components/SkipSale";


/** Plain-language reason a line can't be used right now. */
function reasonText(reason: string): string {
  const map: Record<string, string> = {
    SUBMISSIONS_DISABLED: "The host has paused submissions",
    FREE_LINE_DISABLED: "The free line is closed right now",
    TIER_DISABLED: "This tier is closed right now",
    ACTIVE_FREE_LIMIT_REACHED: "You already have a free track waiting",
    TOTAL_FREE_LIMIT_REACHED: "You've used your free submissions for this broadcast",
    TOTAL_FREE_CAPACITY_REACHED: "The free line is full",
    USER_TIER_LIMIT_REACHED: "You've reached the limit for this tier",
    TOTAL_TIER_CAPACITY_REACHED: "This tier is full",
    BLOCKED_BY_HOST: "Not available for your account",
    ARTIST_ACTIVE_LIMIT_REACHED: "You have as many songs waiting as this host allows. Add more once one plays.",
    ARTIST_TOTAL_LIMIT_REACHED: "You've sent as many songs as this host allows this broadcast",
    LINE_FULL: "Full right now. It opens again as songs play.",
    THIS_ARTIST_ACTIVE_LIMIT_REACHED: "This artist has as many songs waiting as this host allows for one artist. Add more once one plays.",
    THIS_ARTIST_TOTAL_LIMIT_REACHED: "This artist has sent as many songs as this host allows for one artist this broadcast",
    THIS_ARTIST_FREE_LIMIT_REACHED: "This artist has used this host's free songs for one artist this broadcast",
  };
  return map[reason] ?? reason.replace(/_/g, " ").toLowerCase();
}

interface SubmissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string;
  sessionTitle: string;
  onSubmissionSuccess: () => void;
  /** The host's live title and "More information", shown above the picker. */
  liveTitle?: string | null;
  moreInfo?: string | null;
}

/** Longest note an artist can leave the host */
const NOTE_MAX = 300;

/** A fresh key per send attempt, so a retried request never makes a second submission */
function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `sub_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

export const SubmissionModal: React.FC<SubmissionModalProps> = ({
  isOpen,
  onClose,
  sessionId,
  sessionTitle,
  onSubmissionSuccess,
  liveTitle,
  moreInfo,
}) => {
  const [step, setStep] = React.useState<
    "SELECT_TRACK" | "SELECT_TIER" | "PAYMENT" | "SUCCESS"
  >("SELECT_TRACK");
  const [eligibility, setEligibility] =
    React.useState<SubmissionEligibilityResponse | null>(null);
  const [tracks, setTracks] = React.useState<TrackSummary[]>([]);
  const [selectedTrack, setSelectedTrack] = React.useState<TrackSummary | null>(
    null,
  );
  const [selectedTier, setSelectedTier] =
    React.useState<TierEligibilityInfo | null>(null);
  // Extra songs for a priority tier that includes several (one payment)
  const [slotPick, setSlotPick] = React.useState<SlotPick>(NO_SLOTS);
  const extraTrackIds = slotPick.trackIds;
  const [noteToHost, setNoteToHost] = React.useState("");
  // The note as typed now, for a send that started before they finished typing
  const noteRef = React.useRef(noteToHost);
  noteRef.current = noteToHost;
  const [isFreeSubmission, setIsFreeSubmission] = React.useState(true);

  // Artist Identity State
  const [identities, setIdentities] = React.useState<ArtistIdentitySummary[]>([]);
  const [selectedArtistId, setSelectedArtistId] = React.useState<string>("none");
  const [showAddArtist, setShowAddArtist] = React.useState(false);
  const [newArtistName, setNewArtistName] = React.useState("");
  const [newSpotifyUrl, setNewSpotifyUrl] = React.useState("");
  const [isCreatingArtist, setIsCreatingArtist] = React.useState(false);
  const [artistError, setArtistError] = React.useState<string | null>(null);

  const [isLoading, setIsLoading] = React.useState(true);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showUploader, setShowUploader] = React.useState(false);
  // Uploading here: the line it goes to ("FREE" or a tier's id), picked before uploading
  const [uploadLine, setUploadLine] = React.useState<string>("FREE");
  const uploadLineRef = React.useRef(uploadLine);
  uploadLineRef.current = uploadLine;
  // A song just uploaded here that the server is still checking
  const [checkingSong, setCheckingSong] = React.useState(false);
  // A song just uploaded here being sent to the host on its own
  const [sendingUpload, setSendingUpload] = React.useState(false);
  // Why a just-uploaded song is waiting on the line picker instead of being sent
  const [uploadNotice, setUploadNotice] = React.useState<string | null>(null);
  const checkRun = React.useRef(0);
  // Your songs already waiting in this live, so a song in line isn't sent twice
  const [myWaiting, setMyWaiting] = React.useState<MyQueuePosition[]>([]);
  const [moveUpQuote, setMoveUpQuote] = React.useState<UpgradeOptions | null>(null);

  // Fetch eligibility, tracks, and user artist identities on open
  React.useEffect(() => {
    if (!isOpen) {
      // Reset modal state
      setStep("SELECT_TRACK");
      setSelectedTrack(null);
      setSelectedTier(null);
      setSlotPick(NO_SLOTS);
      setIsFreeSubmission(true);
      setError(null);
      setShowUploader(false);
      setCheckingSong(false);
      setSendingUpload(false);
      setUploadNotice(null);
      setNoteToHost("");
      checkRun.current++;
      setShowAddArtist(false);
      setNewArtistName("");
      setNewSpotifyUrl("");
      setArtistError(null);
      return;
    }

    const fetchData = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [eligibilityData, trackList, artistList, waiting] = await Promise.all([
          api.liveSessions.getSubmissionEligibility(sessionId),
          api.tracks.list(),
          api.artists.list().catch(() => [] as ArtistIdentitySummary[]),
          api.liveSessions.getMyPositions(sessionId).catch(() => [] as MyQueuePosition[]),
        ]);
        setMyWaiting(waiting || []);
        setEligibility(eligibilityData);
        setTracks(trackList.filter((t) => t.processingState === "READY"));
        setIdentities(artistList || []);

        // Default selection
        if (eligibilityData.free?.available) {
          setIsFreeSubmission(true);
          setSelectedTier(eligibilityData.free);
        } else if (
          eligibilityData.priorityTiers &&
          eligibilityData.priorityTiers.length > 0
        ) {
          const firstAvail = eligibilityData.priorityTiers.find(
            (t) => t.available,
          );
          if (firstAvail) {
            setIsFreeSubmission(false);
            setSelectedTier(firstAvail);
          }
        }
      } catch (err: any) {
        setError(err?.message || "Couldn't load this host's submit options. Check your connection and try again.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [isOpen, sessionId]);

  const handleTrackSelect = (track: TrackSummary, artists: ArtistIdentitySummary[] = identities) => {
    setSelectedTrack(track);
    // The artist the song is filed under in your library; else your default
    // artist; else your first. You can still pick another before sending.
    const ownId = track.artistIdentityId && artists.some((i) => i.id === track.artistIdentityId) ? track.artistIdentityId : null;
    const defaultId = artists.find((i) => i.isDefault)?.id;
    setSelectedArtistId(ownId ?? defaultId ?? (artists.length > 0 ? artists[0].id : "none"));
  };

  /**
   * Sends a song just uploaded here, so finishing the upload finishes the
   * submit, on the line picked before uploading: the free line sends it in;
   * a paid line goes straight to paying (a multi-song line first asks for its
   * other songs). If that line isn't open any more (or the send fails), the
   * song waits on the line step for their press.
   */
  const sendUploadedTrack = async (track: TrackSummary, artists: ArtistIdentitySummary[], run: number) => {
    const artistId =
      track.artistIdentityId && artists.some((i) => i.id === track.artistIdentityId)
        ? track.artistIdentityId
        : artists.find((i) => i.isDefault)?.id ?? artists[0]?.id ?? null;
    setSelectedTrack(track);
    setSelectedArtistId(artistId ?? "none");
    setUploadNotice(null);
    setSendingUpload(true);
    const waitForPress = (notice: string) => {
      setUploadNotice(notice);
      setStep("SELECT_TIER");
    };
    try {
      const fresh = await api.liveSessions.getSubmissionEligibility(sessionId, artistId).catch(() => null);
      if (run !== checkRun.current) return;
      if (!fresh) {
        waitForPress("Your song is uploaded. Pick how to send it below.");
        return;
      }
      setEligibility(fresh);
      const wanted = uploadLineRef.current;
      if (wanted !== "FREE") {
        // A paid line picked before uploading: straight to paying for it
        const tier = fresh.priorityTiers?.find((t) => t.tierSnapshotId === wanted) ?? null;
        if (!tier || !tier.available) {
          const other = fresh.priorityTiers?.find((t) => t.available) ?? null;
          if (other) {
            setIsFreeSubmission(false);
            setSelectedTier(other);
          } else if (fresh.free?.available) {
            setIsFreeSubmission(true);
            setSelectedTier(fresh.free);
          }
          waitForPress(
            `Your song is uploaded, but ${tier?.name ?? "that line"} isn't open for it right now${
              tier?.reason ? ` (${reasonText(tier.reason).toLowerCase()})` : ""
            }. Pick another way to send it below.`,
          );
          return;
        }
        setIsFreeSubmission(false);
        setSelectedTier(tier);
        if ((tier.trackCount ?? 1) > 1) {
          // Its other slots are picked on the line step, then they pay
          waitForPress(`Your song is uploaded. ${tier.name} covers ${tier.trackCount} songs: pick the others below, then pay.`);
          return;
        }
        const paid = await api.liveSessions.createSubmission(
          sessionId,
          {
            sourceTrackId: track.id,
            artistIdentityId: artistId,
            tierSnapshotId: tier.tierSnapshotId,
            ...(noteRef.current.trim() ? { noteToHost: noteRef.current.trim() } : {}),
          },
          newIdempotencyKey(),
        );
        if (run !== checkRun.current) return;
        if (paid.checkoutUrl) {
          setStep("PAYMENT");
          goToCheckout(paid.checkoutUrl);
          return;
        }
        onSubmissionSuccess();
        setStep("SUCCESS");
        return;
      }
      if (!fresh.free?.available) {
        const firstPaid = fresh.priorityTiers?.find((t) => t.available) ?? null;
        if (firstPaid) {
          setIsFreeSubmission(false);
          setSelectedTier(firstPaid);
        } else {
          setSelectedTier(fresh.free);
        }
        waitForPress(
          firstPaid
            ? "Your song is uploaded. The free line isn't open right now, so pick how to send it below."
            : "Your song is uploaded, but no line is open for it right now. It's saved in your library for later.",
        );
        return;
      }
      setIsFreeSubmission(true);
      setSelectedTier(fresh.free);
      await api.liveSessions.createSubmission(
        sessionId,
        {
          sourceTrackId: track.id,
          artistIdentityId: artistId,
          ...(noteRef.current.trim() ? { noteToHost: noteRef.current.trim() } : {}),
        },
        newIdempotencyKey(),
      );
      onSubmissionSuccess();
      if (run !== checkRun.current) return;
      setStep("SUCCESS");
    } catch (err: any) {
      if (run !== checkRun.current) return;
      setError(err?.message || "Couldn't send your song. Try again.");
      waitForPress("Your song is uploaded, but it couldn't be sent on its own. Check below and press Submit.");
    } finally {
      if (run === checkRun.current) setSendingUpload(false);
    }
  };

  /**
   * A new upload is checked by the server before it can be sent, which takes
   * a few seconds. Wait for it, then send it.
   */
  const handleTrackUploadSuccess = async (trackId?: string) => {
    setShowUploader(false);
    setError(null);
    const run = ++checkRun.current;
    let artists = identities;
    try {
      artists = (await api.artists.list().catch(() => identities)) || [];
      setIdentities(artists);
    } catch {
      /* keep the artists we have */
    }
    if (trackId) setCheckingSong(true);
    const deadline = Date.now() + 90_000;
    try {
      while (run === checkRun.current) {
        const trackList = await api.tracks.list();
        if (run !== checkRun.current) return;
        setTracks(trackList.filter((t) => t.processingState === "READY"));
        const mine = trackId ? trackList.find((t) => t.id === trackId) : undefined;
        if (!trackId || !mine) {
          setCheckingSong(false);
          return;
        }
        if (mine.processingState === "READY") {
          setCheckingSong(false);
          await sendUploadedTrack(mine, artists, run);
          return;
        }
        if (mine.processingState === "FAILED") {
          setCheckingSong(false);
          setError("That file couldn't be read as a song. Try another file, or export it again as MP3 or WAV.");
          return;
        }
        if (Date.now() > deadline) {
          setCheckingSong(false);
          setError("Your song is still being checked. It will show here when it's ready, so try again in a minute.");
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch {
      if (run === checkRun.current) {
        setCheckingSong(false);
        setError("Couldn't refresh your library. Check your connection and try again.");
      }
    }
  };

  const handleCreateNewArtistInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newArtistName.trim()) {
      setArtistError("Artist name is required.");
      return;
    }
    if (newSpotifyUrl.trim() && !detectArtistLinkPlatform(newSpotifyUrl)) {
      setArtistError("Artist link must be a Spotify, Apple Music or YouTube page.");
      return;
    }

    setIsCreatingArtist(true);
    setArtistError(null);
    try {
      const created = await api.artists.create({
        artistName: newArtistName.trim(),
        spotifyUrl: newSpotifyUrl.trim() || undefined,
        isDefault: identities.length === 0,
      });

      const updatedIdentities = await api.artists.list();
      setIdentities(updatedIdentities);
      setSelectedArtistId(created.id);
      setShowAddArtist(false);
      setNewArtistName("");
      setNewSpotifyUrl("");
    } catch (err: any) {
      setArtistError(err?.message || "Couldn't add that artist. Try again.");
    } finally {
      setIsCreatingArtist(false);
    }
  };

  const handleProceedToTier = () => {
    if (!selectedTrack) {
      setError("Pick a song first.");
      return;
    }
    setError(null);
    setUploadNotice(null);
    setStep("SELECT_TIER");
  };

  // The host may limit each artist: recheck what's open for the artist picked
  React.useEffect(() => {
    if (!isOpen || step !== "SELECT_TIER") return;
    let alive = true;
    api.liveSessions
      .getSubmissionEligibility(sessionId, selectedArtistId === "none" ? null : selectedArtistId)
      .then((fresh) => {
        if (!alive) return;
        setEligibility(fresh);
        // Keep the line they picked if it's still open, else the first open one
        const same = isFreeSubmission
          ? fresh.free
          : fresh.priorityTiers?.find((t) => t.tierSnapshotId === selectedTier?.tierSnapshotId) ?? null;
        if (same?.available) {
          setSelectedTier(same);
          return;
        }
        const firstPaid = fresh.priorityTiers?.find((t) => t.available) ?? null;
        if (fresh.free?.available) {
          setIsFreeSubmission(true);
          setSelectedTier(fresh.free);
        } else if (firstPaid) {
          setIsFreeSubmission(false);
          setSelectedTier(firstPaid);
        } else if (same) {
          setSelectedTier(same); // nothing open: show why on the line they picked
        }
      })
      .catch(() => {
        /* keep what we had; the server checks again on submit */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step, selectedArtistId, sessionId]);

  const handleConfirmSubmission = async () => {
    if (!selectedTrack) {
      setError("Pick a song first.");
      return;
    }
    if (!isFreeSubmission && tierSongs > 1 && !slotPick.confirmedEmpty) {
      setError("Pick the other songs in this tier first, or choose that you don't want to add them.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const idempotencyKey = newIdempotencyKey();

    const effectiveArtistIdentityId =
      selectedArtistId === "none" ? null : selectedArtistId;

    try {
      if (isFreeSubmission) {
        // Free Line Submission
        await api.liveSessions.createSubmission(
          sessionId,
          {
            sourceTrackId: selectedTrack.id,
            artistIdentityId: effectiveArtistIdentityId,
            ...(noteToHost.trim() ? { noteToHost: noteToHost.trim() } : {}),
          },
          idempotencyKey,
        );
        setStep("SUCCESS");
        onSubmissionSuccess();
      } else {
        // Priority Tier Submission (requires Stripe payment)
        if (!selectedTier || !selectedTier.tierSnapshotId) {
          throw new Error("Pick how you want to send it first.");
        }

        const res = await api.liveSessions.createSubmission(
          sessionId,
          {
            sourceTrackId: selectedTrack.id,
            ...(extraTrackIds.length ? { additionalTrackIds: extraTrackIds } : {}),
            ...(slotPick.boostIds.length ? { boostQueueEntryIds: slotPick.boostIds } : {}),
            ...(slotPick.random ? { randomFreeLineCount: slotPick.random } : {}),
            artistIdentityId: effectiveArtistIdentityId,
            tierSnapshotId: selectedTier.tierSnapshotId,
            ...(noteToHost.trim() ? { noteToHost: noteToHost.trim() } : {}),
          },
          idempotencyKey,
        );

        if (res.checkoutUrl) {
          // Pay on Stripe's own page; it sends them back to "My submissions"
          setStep("PAYMENT");
          goToCheckout(res.checkoutUrl);
          return;
        } else {
          // If no payment was required
          setStep("SUCCESS");
          onSubmissionSuccess();
        }
      }
    } catch (err: any) {
      setError(
        err?.message || "Couldn't send your song. Try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  // Uploading here: keep the picked line on one that's open (free first)
  React.useEffect(() => {
    if (!showUploader || !eligibility) return;
    const open = (id: string) =>
      id === "FREE"
        ? Boolean(eligibility.free?.available)
        : Boolean(eligibility.priorityTiers?.find((t) => t.tierSnapshotId === id)?.available);
    if (open(uploadLine)) return;
    if (eligibility.free?.available) setUploadLine("FREE");
    else {
      const first = eligibility.priorityTiers?.find((t) => t.available);
      if (first?.tierSnapshotId) setUploadLine(first.tierSnapshotId);
    }
  }, [showUploader, eligibility, uploadLine]);

  // The picked song is already waiting in this live: it can't join the free
  // line again, and paying moves that same entry up instead of adding a copy.
  const waitingCopy = selectedTrack ? myWaiting.find((p) => p.sourceTrackId === selectedTrack.id) ?? null : null;
  const waitingRank = waitingCopy?.priorityRank ?? 0;
  React.useEffect(() => {
    setMoveUpQuote(null);
    if (!isOpen || !waitingCopy || waitingCopy.position === 0) return;
    let alive = true;
    api.submissions
      .getUpgradeOptions(waitingCopy.submissionId)
      .then((q) => {
        if (alive) setMoveUpQuote(q);
      })
      .catch(() => {
        /* show the tier's own price; the server works out the real amount */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, waitingCopy?.submissionId, waitingCopy?.position]);
  /** For a one-song tier, what moving the waiting copy there costs */
  const moveUpOption = (tier: TierEligibilityInfo) =>
    waitingCopy && (tier.trackCount ?? 1) === 1
      ? moveUpQuote?.options.find((o) => o.tierSnapshotId === tier.tierSnapshotId) ?? null
      : null;
  const freeOpen = Boolean(eligibility?.free?.available) && !waitingCopy;
  const tierBlock = (tier: TierEligibilityInfo): string | null => {
    if (!waitingCopy) return null;
    if (waitingCopy.position === 0) return "This song is in the host's player right now";
    if ((tier.priorityRank ?? 0) <= waitingRank) {
      return `Your song is already waiting in ${waitingCopy.tierName ?? "this line"} or higher`;
    }
    const opt = moveUpOption(tier);
    if (opt && !opt.available && opt.reason === "DIFFERENCE_TOO_SMALL") {
      return "The difference is under $0.50, too small to charge. Ask the host to move you instead.";
    }
    return null;
  };
  const tierOpen = (tier: TierEligibilityInfo) => tier.available && !tierBlock(tier);
  const tierPrice = (tier: TierEligibilityInfo) => moveUpOption(tier)?.costCents ?? tier.priceCents;
  const selectionOpen = selectedTier ? (isFreeSubmission ? freeOpen : tierOpen(selectedTier)) : false;

  // Steer the choice off lines this song can't use
  React.useEffect(() => {
    if (step !== "SELECT_TIER" || !waitingCopy || !eligibility) return;
    if (selectedTier && selectionOpen) return;
    const firstOpen = eligibility.priorityTiers?.find((t) => tierOpen(t)) ?? null;
    if (firstOpen) {
      setIsFreeSubmission(false);
      setSelectedTier(firstOpen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, waitingCopy?.queueEntryId, eligibility, moveUpQuote, selectedTier?.tierSnapshotId, isFreeSubmission]);

  // How many songs this purchase can hold: the tier's count, capped by the
  // host's per-person limit (paid songs skip it unless the host counts them)
  const limitsCoverChoice = isFreeSubmission || Boolean(eligibility?.artistLimits?.appliesToPaid);
  const remainingForArtist = limitsCoverChoice ? eligibility?.artistLimits?.remaining ?? null : null;
  const tierSongs = !isFreeSubmission && selectedTier ? selectedTier.trackCount ?? 1 : 1;
  const songsAllowed = Math.max(1, remainingForArtist === null ? tierSongs : Math.min(tierSongs, remainingForArtist));
  const slotsUsed = 1 + slotPick.trackIds.length + slotPick.boostIds.length + slotPick.random;
  const pickedTracks = [
    ...(selectedTrack ? [selectedTrack] : []),
    ...extraTrackIds
      .map((id) => tracks.find((t) => t.id === id))
      .filter((t): t is TrackSummary => Boolean(t)),
  ];


  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        step === "PAYMENT"
          ? "Secure Payment"
          : step === "SUCCESS"
            ? "Submission Received!"
            : `Submit Track to ${sessionTitle}`
      }
    >
      <div className="space-y-6">
        {(step === "SELECT_TRACK" || step === "SELECT_TIER") && (liveTitle || moreInfo) && (
          <HostInfo liveTitle={liveTitle} moreInfo={moreInfo} />
        )}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-12 space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
            <p className="text-sm text-zinc-400">Loading live station limits...</p>
          </div>
        ) : step === "SUCCESS" ? (
          <div className="text-center py-8 space-y-4">
            <div className="h-14 w-14 bg-emerald-950/50 border border-emerald-800 text-emerald-400 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-bold text-zinc-100">
              You're in the queue!
            </h3>
            <p className="text-sm text-zinc-400 max-w-sm mx-auto">
              {pickedTracks.length > 1 && !isFreeSubmission ? (
                <>
                  {pickedTracks.map((t) => `"${t.songName}"`).join(", ")} are in line. Keep the
                  host's stream open to hear them played. You can follow their places in the queue
                  on this page.
                </>
              ) : (
                <>
                  "{selectedTrack?.songName}" by{" "}
                  {selectedTrack?.artistIdentity?.artistName} is in line. Keep the host's
                  stream open to hear it played. You can follow its place in the queue on this page.
                </>
              )}
            </p>
            <div className="pt-4">
              <Button variant="primary" onClick={onClose} className="w-full">
                See the queue
              </Button>
            </div>
          </div>
        ) : step === "PAYMENT" ? (
          <div className="flex flex-col items-center justify-center py-12 space-y-3 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
            <p className="text-sm font-semibold text-zinc-200">Taking you to Stripe to pay…</p>
            <p className="text-xs text-zinc-400 max-w-xs">
              Your song is held in the queue while you pay. If you back out, it's released.
            </p>
          </div>
        ) : step === "SELECT_TIER" ? (
          <div className="space-y-5">
            {uploadNotice && (
              <div role="status" className="flex items-start gap-2 p-3 rounded-md border border-violet-500/30 bg-violet-950/20 text-sm text-violet-200">
                <Info className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{uploadNotice}</span>
              </div>
            )}
            {/* Selected Track Summary */}
            <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-lg flex items-center justify-between text-sm">
              <div className="flex items-center gap-2.5">
                <Music className="h-4 w-4 text-violet-400" />
                <span className="font-semibold text-zinc-200">
                  {selectedTrack?.songName}
                </span>
                <span className="text-zinc-400">
                  • {selectedTrack?.artistIdentity?.artistName || "Track"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStep("SELECT_TRACK")}
                className="text-xs text-violet-400 hover:text-violet-300"
              >
                Change Track
              </button>
            </div>

            {/* Artist Identity Attribution Selector */}
            <div className="space-y-3 p-4 rounded-xl border glass">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                  Artist Attribution & Spotify Link
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddArtist(!showAddArtist);
                    setArtistError(null);
                  }}
                  className="text-xs font-semibold text-violet-400 hover:text-violet-300 flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showAddArtist ? "Cancel" : "Add New Artist"}
                </button>
              </div>

              {/* Inline Create New Artist Form */}
              {showAddArtist && (
                <form
                  onSubmit={handleCreateNewArtistInline}
                  className="p-3.5 rounded-lg border border-violet-500/40 bg-violet-950/20 space-y-3"
                >
                  <div className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                    <span>Create New Artist Identity</span>
                  </div>

                  {artistError && (
                    <div className="p-2 rounded bg-red-950/50 border border-red-800 text-[11px] text-red-300 flex items-center gap-1.5">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span>{artistError}</span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div>
                      <input
                        type="text"
                        placeholder="Artist Name (e.g. Solar Echo)"
                        value={newArtistName}
                        onChange={(e) => setNewArtistName(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-violet-500"
                        required
                      />
                    </div>
                    <ArtistLinkField value={newSpotifyUrl} onChange={setNewSpotifyUrl} disabled={isCreatingArtist} compact />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddArtist(false)}
                      disabled={isCreatingArtist}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isLoading={isCreatingArtist}
                      disabled={!newArtistName.trim() || isCreatingArtist}
                      className="text-xs"
                    >
                      Save & Select Artist
                    </Button>
                  </div>
                </form>
              )}

              {/* Artist Choices */}
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {/* Option 1: No Artist */}
                <div
                  onClick={() => setSelectedArtistId("none")}
                  className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                    selectedArtistId === "none"
                      ? "border-violet-500 bg-violet-950/20"
                      : "border-zinc-800 bg-zinc-950/50 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="artistAttribution"
                      checked={selectedArtistId === "none"}
                      onChange={() => setSelectedArtistId("none")}
                      className="h-4 w-4 text-violet-600 focus:ring-violet-500"
                    />
                    <div>
                      <span className="text-xs font-bold text-zinc-200">
                        No Artist
                      </span>
                      <p className="text-[11px] text-zinc-500">
                        Track will be submitted under song name with no artist persona attached
                      </p>
                    </div>
                  </div>
                </div>

                {/* Option 2: Owned Artist Identities */}
                {identities.map((identity) => {
                  const isSelected = selectedArtistId === identity.id;
                  return (
                    <div
                      key={identity.id}
                      onClick={() => setSelectedArtistId(identity.id)}
                      className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                        isSelected
                          ? "border-violet-500 bg-violet-950/20"
                          : "border-zinc-800 bg-zinc-950/50 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="radio"
                          name="artistAttribution"
                          checked={isSelected}
                          onChange={() => setSelectedArtistId(identity.id)}
                          className="h-4 w-4 text-violet-600 focus:ring-violet-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-zinc-100 truncate">
                              {identity.artistName}
                            </span>
                            {identity.isDefault && (
                              <span className="text-[11px] px-1.5 py-0.2 rounded bg-violet-500/20 text-violet-300 font-semibold border border-violet-500/30">
                                Default
                              </span>
                            )}
                          </div>
                          {identity.biography && (
                            <p className="text-[11px] text-zinc-400 truncate max-w-xs">
                              {identity.biography}
                            </p>
                          )}
                        </div>
                      </div>

                      {identity.spotifyUrl && (
                        <span className="shrink-0 ml-2">
                          <ArtistLinkChip url={identity.spotifyUrl} artistName={identity.artistName} size="xs" />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {eligibility?.free.reason === "BLOCKED_BY_HOST" && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-900 bg-rose-950/40 text-sm text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>This host isn't accepting submissions from your account.</span>
              </div>
            )}

            {/* Optional note the host sees under the song in their player */}
            <div className="space-y-1.5">
              <label
                htmlFor="note-to-host"
                className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider"
              >
                Note to the host <span className="normal-case tracking-normal font-normal text-zinc-500">(optional)</span>
              </label>
              <textarea
                id="note-to-host"
                value={noteToHost}
                maxLength={NOTE_MAX}
                rows={2}
                onChange={(e) => setNoteToHost(e.target.value)}
                placeholder="e.g. First single from my EP. Listen for the drop at 1:20!"
                className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 resize-none"
              />
              <p className="flex justify-between text-[11px] text-zinc-500">
                <span>Only the host sees this, under your song while it plays.</span>
                <span className="tabular-nums">
                  {noteToHost.length}/{NOTE_MAX}
                </span>
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                Select Queue Placement Tier
              </label>

              {waitingCopy && (
                <div className="flex gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-violet-100">
                  <Info className="h-4 w-4 shrink-0 text-violet-300" />
                  <span>
                    {waitingCopy.position === 0 ? (
                      <>&ldquo;{waitingCopy.songName}&rdquo; is in the host&apos;s player right now.</>
                    ) : (
                      <>
                        &ldquo;{waitingCopy.songName}&rdquo; is already waiting
                        {waitingCopy.tierName ? ` in ${waitingCopy.tierName}` : " in the free line"} (#{waitingCopy.position}).
                        Picking a paid line moves it up. It won&apos;t be added twice.
                      </>
                    )}
                  </span>
                </div>
              )}

              {/* Free Line Option */}
              {eligibility?.free && (
                <div
                  onClick={() => {
                    if (freeOpen) {
                      setIsFreeSubmission(true);
                      setSelectedTier(eligibility.free);
                    }
                  }}
                  className={`p-4 rounded-lg border transition-all ${
                    isFreeSubmission
                      ? "border-violet-500 bg-violet-950/20"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  } ${
                    freeOpen
                      ? "cursor-pointer"
                      : "opacity-50 cursor-not-allowed"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="tierSelection"
                        checked={isFreeSubmission}
                        disabled={!freeOpen}
                        onChange={() => {
                          setIsFreeSubmission(true);
                          setSelectedTier(eligibility.free);
                        }}
                        className="h-4 w-4 text-violet-600 focus:ring-violet-500"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-zinc-100">
                            Free Line
                          </span>
                          <Badge variant="info">Standard Queue</Badge>
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          Standard chronological review by host
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-bold text-zinc-200">
                      $0.00
                    </span>
                  </div>
                  {!freeOpen && (
                    <div className="mt-2 pt-2 border-t border-zinc-800/80 text-xs text-amber-400 flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{waitingCopy ? "This song is already in this host's queue" : reasonText(eligibility.free.reason)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Priority Tiers */}
              {eligibility?.priorityTiers &&
                eligibility.priorityTiers.map((tier) => {
                  const isSelected =
                    !isFreeSubmission &&
                    selectedTier?.tierSnapshotId === tier.tierSnapshotId;
                  return (
                    <div
                      key={tier.tierSnapshotId || tier.name}
                      onClick={() => {
                        if (tierOpen(tier)) {
                          setIsFreeSubmission(false);
                          setSelectedTier(tier);
                        }
                      }}
                      className={`p-4 rounded-lg border transition-all ${
                        isSelected
                          ? "border-violet-500 bg-violet-950/20 shadow-md shadow-violet-900/10"
                          : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                      } ${
                        tierOpen(tier)
                          ? "cursor-pointer"
                          : "opacity-50 cursor-not-allowed"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="tierSelection"
                            checked={isSelected}
                            disabled={!tierOpen(tier)}
                            onChange={() => {
                              setIsFreeSubmission(false);
                              setSelectedTier(tier);
                            }}
                            className="h-4 w-4 text-violet-600 focus:ring-violet-500"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-zinc-100">
                                {tier.name}
                              </span>
                              <Badge variant="info" className="gap-1">
                                <Sparkles className="h-3 w-3" /> Priority Rank{" "}
                                {tier.priorityRank}
                              </Badge>
                              {tier.regularPriceCents && <SaleTag endsAt={tier.saleEndsAt} />}
                            </div>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {(tier.trackCount ?? 1) > 1
                                ? `${tier.trackCount} songs, one payment. Each one skips ahead of free submissions.`
                                : "Fast-tracks ahead of free submissions"}
                            </p>
                          </div>
                        </div>
                        <span className="text-right">
                          {tier.regularPriceCents && !moveUpOption(tier) && (
                            <s className="block text-[11px] font-semibold text-zinc-500">
                              {formatCents(tier.regularPriceCents)}
                            </s>
                          )}
                          <span className="block text-base font-extrabold text-violet-400">
                            {formatCents(tierPrice(tier))}
                          </span>
                          {(tier.trackCount ?? 1) > 1 && (
                            <span className="block text-[11px] font-semibold text-zinc-400">
                              for {tier.trackCount} songs
                            </span>
                          )}
                          {moveUpOption(tier) && tierPrice(tier) !== tier.priceCents && (
                            <span className="block text-[11px] font-semibold text-zinc-400">
                              the difference to move up
                            </span>
                          )}
                        </span>
                      </div>
                      {!tierOpen(tier) && (
                        <div className="mt-2 pt-2 border-t border-zinc-800/80 text-xs text-amber-400 flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{tierBlock(tier) ?? reasonText(tier.reason)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            {remainingForArtist !== null && remainingForArtist > 0 && (
              <p className="text-xs text-zinc-400 flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                This host lets you add {remainingForArtist} more song{remainingForArtist === 1 ? "" : "s"} right now.
              </p>
            )}

            {/* Multi-song tier: what each of the other slots is used for */}
            {!isFreeSubmission && tierSongs > 1 && selectedTier && (
              <div className="space-y-3 p-4 rounded-xl border border-violet-500/40 bg-violet-950/20">
                <div className="flex items-center justify-between gap-3">
                  <span className="block text-xs font-semibold text-zinc-200 uppercase tracking-wider">Songs in this purchase</span>
                  <span className="text-xs font-bold text-violet-300 tabular-nums">
                    {slotsUsed} of {tierSongs}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Song 1 is <b className="text-zinc-200">{selectedTrack?.songName}</b>.
                </p>
                <PrioritySlotsPicker
                  key={selectedTier.tierSnapshotId}
                  sessionId={sessionId}
                  slotCount={tierSongs - 1}
                  ownLimit={Math.max(0, songsAllowed - 1)}
                  tracks={tracks.filter((t) => t.id !== selectedTrack?.id)}
                  tierName={selectedTier.name}
                  tierRank={selectedTier.priorityRank ?? 0}
                  onChange={setSlotPick}
                  onTrackReady={(t) => setTracks((list) => (list.some((x) => x.id === t.id) ? list : [t, ...list]))}
                />
                <p className="text-[11px] text-zinc-500">The artist you chose above is used for your own songs.</p>
              </div>
            )}

            {/* Submission Legal & Rights Notice */}
            <div className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800 text-[11px] text-zinc-400 space-y-1">
              <p className="leading-relaxed">
                By submitting, you represent that you own all master & publishing rights to this track and grant the broadcaster a limited live review license under our{" "}
                <Link href="/terms" target="_blank" className="text-violet-400 hover:underline">
                  Terms of Service
                </Link>
                . {isFreeSubmission ? "Free Line submissions are reviewed in standard chronological queue order." : "Priority orders fast-track placement without outcome guarantee."}
              </p>
            </div>

            {/* Actions */}
            {error && (
              <div role="alert" className="flex items-center gap-2 p-3 bg-red-950/50 border border-red-800 rounded-md text-red-300 text-sm">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {!isFreeSubmission && tierSongs > 1 && !slotPick.confirmedEmpty && (
              <p className="text-xs text-amber-300 text-right">
                Pick your other {tierSongs - 1 === 1 ? "song" : "songs"} above, or choose that you don&apos;t want to add{" "}
                {tierSongs - 1 === 1 ? "another" : "more"}, to pay.
              </p>
            )}
            <div className="flex items-center justify-between pt-4 border-t border-zinc-800">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep("SELECT_TRACK")}
              >
                Back
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={isSubmitting}
                disabled={!selectedTier || !selectionOpen || isSubmitting || (!isFreeSubmission && tierSongs > 1 && !slotPick.confirmedEmpty)}
                onClick={handleConfirmSubmission}
                className="gap-2"
              >
                {isFreeSubmission ? (
                  "Submit to Free Line"
                ) : (
                  <>
                    <CreditCard className="h-4 w-4" />
                    {tierSongs > 1
                      ? `Pay ${formatCents(selectedTier?.priceCents || 0)} for ${slotsUsed} song${slotsUsed === 1 ? "" : "s"}`
                      : waitingCopy && selectedTier
                        ? `Pay ${formatCents(tierPrice(selectedTier))} to move it up`
                        : `Proceed to Payment (${formatCents(selectedTier?.priceCents || 0)})`}
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : (
          /* Step 1: SELECT_TRACK */
          <div className="space-y-4">
            {showUploader ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-zinc-200">
                    Upload New Track
                  </h4>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowUploader(false)}
                  >
                    Choose Existing
                  </Button>
                </div>
                <UploadLinePicker
                  eligibility={eligibility}
                  value={uploadLine}
                  onChange={setUploadLine}
                  reasonText={reasonText}
                  formatCents={formatCents}
                />
                <TrackUploader
                  onSuccess={handleTrackUploadSuccess}
                  onCancel={() => setShowUploader(false)}
                  actionLabels={
                    uploadLine === "FREE"
                      ? { file: "Upload and Submit", link: "Add and Submit" }
                      : (() => {
                          const t = eligibility?.priorityTiers?.find((x) => x.tierSnapshotId === uploadLine);
                          return (t?.trackCount ?? 1) > 1
                            ? { file: "Upload and Continue", link: "Add and Continue" }
                            : { file: `Upload and Pay ${formatCents(t?.priceCents ?? 0)}`, link: `Add and Pay ${formatCents(t?.priceCents ?? 0)}` };
                        })()
                  }
                  extraFields={
                    <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="upload-note-to-host"
                        className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider"
                      >
                        Note to the host <span className="normal-case tracking-normal font-normal text-zinc-500">(optional)</span>
                      </label>
                      <textarea
                        id="upload-note-to-host"
                        value={noteToHost}
                        maxLength={NOTE_MAX}
                        rows={2}
                        onChange={(e) => setNoteToHost(e.target.value)}
                        placeholder="e.g. First single from my EP. Listen for the drop at 1:20!"
                        className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 resize-none"
                      />
                      <p className="flex justify-between text-[11px] text-zinc-500">
                        <span>Only the host sees this, under your song while it plays.</span>
                        <span className="tabular-nums">
                          {noteToHost.length}/{NOTE_MAX}
                        </span>
                      </p>
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      By submitting, you represent that you own all master & publishing rights to this track and grant the
                      broadcaster a limited live review license under our{" "}
                      <Link href="/terms" target="_blank" className="text-violet-400 hover:underline">
                        Terms of Service
                      </Link>
                      .
                    </p>
                    </>
                  }
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                    Select Track from Your Music Library
                  </label>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowUploader(true)}
                  >
                    + Upload New Track
                  </Button>
                </div>

                {(checkingSong || sendingUpload) && (
                  <div role="status" className="flex items-center gap-2 p-3 rounded-md border border-violet-500/30 bg-violet-950/20 text-sm text-violet-200">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    <span>
                      {sendingUpload
                        ? "Sending your song to the host…"
                        : "Checking your song. It's sent to the host as soon as it's ready."}
                    </span>
                  </div>
                )}

                {tracks.length === 0 && !checkingSong ? (
                  <div className="text-center py-10 border border-dashed border-zinc-800 rounded-lg p-6 space-y-3">
                    <Music className="h-8 w-8 text-zinc-500 mx-auto" />
                    <p className="text-sm text-zinc-300 font-medium">
                      No ready tracks found in your library
                    </p>
                    <p className="text-xs text-zinc-500">
                      Upload your audio first to submit it to live sessions
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setShowUploader(true)}
                    >
                      Upload Audio Now
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {tracks.map((track) => (
                      <TrackItem
                        key={track.id}
                        track={track}
                        onSelect={(t) => {
                          if (sendingUpload) return;
                          if (checkingSong) {
                            // They picked another song: don't send the upload on its own
                            checkRun.current++;
                            setCheckingSong(false);
                          }
                          handleTrackSelect(t);
                        }}
                        isSelected={selectedTrack?.id === track.id}
                      />
                    ))}
                  </div>
                )}

                {error && (
                  <div role="alert" className="flex items-center gap-2 p-3 bg-red-950/50 border border-red-800 rounded-md text-red-300 text-sm">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-800">
                  <Button type="button" variant="ghost" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!selectedTrack || sendingUpload}
                    onClick={handleProceedToTier}
                  >
                    Continue to Queue Placement
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
};

/** The host's live title and notes (rules, what they want), above the picker. */
function HostInfo({ liveTitle, moreInfo }: { liveTitle?: string | null; moreInfo?: string | null }) {
  const long = (moreInfo?.length ?? 0) > 280 || (moreInfo?.split("\n").length ?? 0) > 5;
  const [open, setOpen] = React.useState(!long);
  return (
    <section className="rounded-lg border border-violet-500/30 bg-violet-950/15 p-3.5 space-y-2">
      {liveTitle && (
        <p className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <span className="h-2 w-2 shrink-0 rounded-full bg-red-500 animate-pulse" aria-hidden />
          {liveTitle}
        </p>
      )}
      {moreInfo && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">From the host</p>
          <p className={`mt-1 whitespace-pre-line text-xs leading-relaxed text-zinc-300 ${open ? "" : "line-clamp-4"}`}>
            {moreInfo}
          </p>
          {long && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="mt-1 text-[11px] font-semibold text-violet-300 hover:text-violet-200"
            >
              {open ? "Show less" : "Read all"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Lines the host turned off: shown, but can't be picked */
const CLOSED_BY_HOST = new Set(["TIER_DISABLED", "FREE_LINE_DISABLED", "SUBMISSIONS_DISABLED"]);

/**
 * Uploading in the Submit window: pick the line first. Free line sends it in
 * when the upload finishes; a paid line goes straight to paying for it.
 * Closed or full lines are shown greyed out with why, and can't be picked.
 */
function UploadLinePicker({
  eligibility,
  value,
  onChange,
  reasonText,
  formatCents,
}: {
  eligibility: SubmissionEligibilityResponse | null;
  value: string;
  onChange: (v: string) => void;
  reasonText: (r: string) => string;
  formatCents: (c: number) => string;
}) {
  if (!eligibility) return null;
  const rows: { id: string; name: string; price: string; note: string | null; open: boolean; why: string | null }[] = [];
  if (eligibility.free) {
    const r = eligibility.free.reason;
    rows.push({
      id: "FREE",
      name: "Free line",
      price: "Free",
      note: "Sent in as soon as it finishes uploading",
      open: Boolean(eligibility.free.available),
      why: eligibility.free.available ? null : r && CLOSED_BY_HOST.has(r) ? "Closed by the host" : r ? reasonText(r) : "Not open",
    });
  }
  for (const t of eligibility.priorityTiers ?? []) {
    if (!t.tierSnapshotId) continue;
    const r = t.reason;
    rows.push({
      id: t.tierSnapshotId,
      name: t.name,
      price: formatCents(t.priceCents),
      note:
        (t.trackCount ?? 1) > 1
          ? `${t.trackCount} songs, one payment: you'll pick the others next`
          : "Skips ahead of the free line. You pay when it finishes uploading",
      open: Boolean(t.available),
      why: t.available ? null : r && CLOSED_BY_HOST.has(r) ? "Closed by the host" : r ? reasonText(r) : "Not open",
    });
  }
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-zinc-300">How to send it</legend>
      <div role="radiogroup" aria-label="How to send it" className="space-y-1.5">
        {rows.map((row) => (
          <label
            key={row.id}
            className={`flex items-start gap-3 rounded-lg border px-3 py-2 ${
              !row.open
                ? "cursor-not-allowed border-zinc-800 opacity-50"
                : value === row.id
                  ? "cursor-pointer border-violet-500 bg-violet-950/30"
                  : "cursor-pointer border-zinc-800 hover:border-zinc-700"
            }`}
          >
            <input
              type="radio"
              name="upload-line"
              value={row.id}
              checked={value === row.id}
              disabled={!row.open}
              onChange={() => row.open && onChange(row.id)}
              className="mt-1 h-4 w-4 accent-violet-500"
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-100">{row.name}</span>
                <span className="text-sm font-bold text-violet-300">{row.price}</span>
              </span>
              <span className={`block text-[11px] ${row.open ? "text-zinc-400" : "text-amber-400"}`}>
                {row.open ? row.note : row.why}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
