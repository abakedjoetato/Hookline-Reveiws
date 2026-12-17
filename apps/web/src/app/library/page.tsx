"use client";

import * as React from "react";
import { Button, Dialog } from "@platform/ui";
import { Plus, UploadCloud, RefreshCw, AlertCircle } from "lucide-react";
import { TrackSummary } from "@platform/types";
import { api } from "../../lib/api";
import { TrackItem } from "../../components/TrackItem";
import { TrackUploader } from "../../components/TrackUploader";

export default function MusicLibraryPage() {
  const [tracks, setTracks] = React.useState<TrackSummary[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = React.useState(false);
  const [activePlayingTrackId, setActivePlayingTrackId] = React.useState<string | null>(null);

  const fetchTracks = async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);
    setError(null);

    try {
      const data = await api.tracks.list();
      setTracks(data);
    } catch (err: any) {
      setError(err?.message || "Failed to load music library");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  React.useEffect(() => {
    fetchTracks();
  }, []);

  // New uploads are checked in the background: refresh until they're ready or failed
  const checking = tracks.some(
    (t) => !t.externalUrl && (t.processingState === "PROCESSING" || t.processingState === "UPLOADING"),
  );
  React.useEffect(() => {
    if (!checking) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 60) {
        clearInterval(timer);
        return;
      }
      api.tracks.list().then(setTracks).catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [checking]);

  return (
    <div className="space-y-6 sm:space-y-8 pb-8">
      {/* Header */}
      <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-10 -top-16 -z-10 h-56 w-[min(36rem,90vw)] rounded-full bg-violet-600/15 blur-3xl"
        />
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-300">Your music</p>
          <h1 className="text-3xl sm:text-5xl font-bold text-zinc-50">Music Library</h1>
          <p className="text-sm text-zinc-400">Manage your audio tracks, metadata, and submissions library</p>
        </div>
        {!isLoading && tracks.length > 0 && (
          <div className="rounded-2xl border glass px-4 py-2.5 text-center self-start sm:self-auto">
            <p className="font-display text-2xl font-bold tabular-nums text-zinc-50">{tracks.length}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {tracks.length === 1 ? "Track" : "Tracks"}
            </p>
          </div>
        )}
      </div>

      {/* Toolbar, stays in view while scrolling */}
      <div className="sticky top-[4.5rem] sm:top-[5.25rem] z-30 flex items-center justify-between gap-2 rounded-2xl border glass-blur p-2.5 shadow-[0_12px_40px_-20px_rgb(0_0_0/0.9)]">
        <p className="pl-2 text-xs font-semibold text-zinc-400">Preview, edit artwork, and choose what's public</p>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchTracks(true)}
            disabled={isLoading || isRefreshing}
            aria-label="Refresh your library"
            title="Refresh"
            className="min-h-[44px] min-w-[44px] px-3"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsUploadModalOpen(true)}
            className="gap-2 min-h-[44px]"
          >
            <Plus className="h-4 w-4" />
            Upload New Track
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 bg-red-950/50 border border-red-800 rounded-lg text-red-300 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tracks List */}
      {isLoading ? (
        <div className="space-y-2" role="status" aria-label="Loading your music library">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[4.5rem] rounded-2xl border glass animate-pulse" />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-zinc-700/60 rounded-2xl glass p-8 space-y-4">
          <div className="h-14 w-14 rounded-full bg-violet-600/10 text-violet-400 flex items-center justify-center mx-auto">
            <UploadCloud className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-zinc-100">
              No tracks uploaded yet
            </h3>
            <p className="text-sm text-zinc-400 max-w-sm mx-auto">
              Upload your audio tracks to easily submit them to live streaming sessions.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => setIsUploadModalOpen(true)}
            className="gap-2 min-h-[44px]"
          >
            <Plus className="h-4 w-4" />
            Upload Your First Track
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">
            {tracks.map((track, index) => (
              <div key={track.id} className="qt-rise-in" style={{ "--i": Math.min(index, 10) } as React.CSSProperties}>
              <TrackItem
                track={track}
                activePlayingTrackId={activePlayingTrackId}
                onPlayToggle={(id) => setActivePlayingTrackId(id)}
                onUpdated={() => fetchTracks(true)}
                onDeleted={() => {
                  if (activePlayingTrackId === track.id) {
                    setActivePlayingTrackId(null);
                  }
                  fetchTracks(true);
                }}
              />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upload Track Dialog */}
      <Dialog
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        title="Upload Audio Track"
      >
        <TrackUploader
          onSuccess={() => {
            setIsUploadModalOpen(false);
            fetchTracks(true);
          }}
          onCancel={() => setIsUploadModalOpen(false)}
        />
      </Dialog>
    </div>
  );
}
