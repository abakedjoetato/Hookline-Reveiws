"use client";

import * as React from "react";
import { Badge, Card, Button } from "@platform/ui";
import { WeeklyTop3Response } from "@platform/types";
import {
  Trophy,
  Award,
  Medal,
  ExternalLink,
  Clock,
  RefreshCw,
  Sparkles,
  HelpCircle,
  Flame,
} from "lucide-react";
import { SpotifyIcon } from "./PublicQueueView";

interface WeeklyTop3CardProps {
  data: WeeklyTop3Response | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  titlePrefix?: string;
}

export const WeeklyTop3Card: React.FC<WeeklyTop3CardProps> = ({
  data,
  isLoading = false,
  onRefresh,
  titlePrefix,
}) => {
  const [showInfo, setShowInfo] = React.useState(false);

  // Gold, silver and bronze stay fixed so the podium reads the same in every theme
  const rankStyle = (rank: number) => {
    switch (rank) {
      case 1:
        return {
          row: "border-amber-400/40 bg-gradient-to-r from-amber-500/10 via-zinc-900/50 to-transparent",
          number: "text-amber-300 drop-shadow-[0_0_14px_rgb(251_191_36/0.45)]",
          icon: <Trophy className="h-4 w-4 text-amber-400 fill-amber-400/20" aria-label="First place" />,
        };
      case 2:
        return {
          row: "border-slate-300/25 bg-gradient-to-r from-slate-400/10 via-zinc-900/50 to-transparent",
          number: "text-slate-200",
          icon: <Medal className="h-4 w-4 text-slate-300 fill-slate-300/20" aria-label="Second place" />,
        };
      case 3:
        return {
          row: "border-orange-500/25 bg-gradient-to-r from-orange-600/10 via-zinc-900/50 to-transparent",
          number: "text-orange-300",
          icon: <Award className="h-4 w-4 text-orange-400 fill-orange-400/20" aria-label="Third place" />,
        };
      default:
        return { row: "border-white/5 bg-zinc-900/40", number: "text-zinc-400", icon: null };
    }
  };
  const topCount = Math.max(1, ...(data?.items ?? []).map((i) => i.qualifyingPlayCount));

  return (
    <Card className="p-5 sm:p-7 space-y-6">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl sm:text-3xl font-bold text-zinc-50 flex items-center gap-2.5">
              <Trophy className="h-6 w-6 text-amber-400 fill-amber-400/20" />
              {titlePrefix ? `${titlePrefix} Weekly Top 3` : "Weekly Top 3"}
            </h2>
            <Badge variant="secondary" className="text-xs bg-zinc-800/80 text-zinc-300 border-zinc-700">
              All hosts
            </Badge>
          </div>
          {data?.period && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 flex-wrap">
              <Clock className="h-3.5 w-3.5 text-zinc-500" />
              <span>
                Window: <strong className="text-zinc-200">{data.period.formattedRange}</strong> ({data.period.timeZone})
              </span>
              <span className="text-zinc-600">•</span>
              <span className="text-zinc-400 italic">Resets Saturday at 00:00 America/New_York</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowInfo(!showInfo)}
            className="text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/10 bg-zinc-900/60 hover:bg-zinc-800 transition-colors"
            title="Qualification rules"
          >
            <HelpCircle className="h-3.5 w-3.5 text-violet-400" />
            Rules
          </button>
          {onRefresh && (
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isLoading}
              className="gap-1.5 text-xs min-h-[36px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          )}
        </div>
      </div>

      {/* Info explanation banner (collapsible) */}
      {showInfo && (
        <div className="p-4 rounded-lg bg-violet-950/30 border border-violet-800/40 text-xs text-zinc-300 space-y-2 leading-relaxed">
          <div className="flex items-center gap-2 font-bold text-violet-300">
            <Sparkles className="h-4 w-4 text-violet-400" />
            <span>How Songs Qualify for Weekly Top 3</span>
          </div>
          <p>
            The Top 3 is site-wide: it counts plays on <strong>every host&apos;s stream</strong> on TheQueue.
          </p>
          <p>
            Rankings are derived strictly from immutable server playback events. To count as a qualifying play, a track must complete at least <strong>120 seconds of continuous playback</strong> on the host's stream.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-zinc-400">
            <li>A host can play a track <strong>as many times as they like</strong>.</li>
            <li>A track counts as a play <strong>once every 4 hours per host</strong>, so a song played by several hosts counts for each. Replays inside that window still play, they just don&apos;t add to the count. Free and paid plays follow the same rule.</li>
            <li><strong>Saturday 00:00 America/New_York</strong> resets the weekly period deterministically.</li>
          </ul>
        </div>
      )}

      {/* Rankings List or Empty State */}
      {data && data.items && data.items.length > 0 ? (
        <ol className="space-y-2.5">
          {data.items.map((item, index) => {
            const style = rankStyle(item.rank);
            const share = Math.max(6, Math.round((item.qualifyingPlayCount / topCount) * 100));
            return (
              <li
                key={item.trackId}
                className={`qt-rise-in qt-lift rounded-2xl border ${style.row} p-3 sm:p-4 flex items-center gap-3 sm:gap-5`}
                style={{ "--i": index } as React.CSSProperties}
              >
                <span
                  className={`font-display w-9 sm:w-12 shrink-0 text-center text-4xl sm:text-5xl font-bold leading-none tabular-nums ${style.number}`}
                >
                  {item.rank}
                </span>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    {style.icon}
                    <h4 className="text-sm sm:text-lg font-bold text-zinc-50 truncate">{item.songName}</h4>
                    {item.rank === 1 && (
                      <span className="hidden sm:inline-flex shrink-0 items-center gap-1 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        <Flame className="h-3 w-3 fill-amber-400 text-amber-400" /> #1 Stream Track
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-zinc-400 truncate">
                    by <span className="text-zinc-200 font-semibold">{item.artistName}</span>
                  </p>
                  {/* Plays compared with the week's leader */}
                  <div className="h-1.5 w-full max-w-md rounded-full bg-zinc-800/80" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-600 to-violet-400 text-violet-400 shadow-[0_0_10px_currentColor]"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="font-display text-lg sm:text-2xl font-bold text-zinc-50 tabular-nums">
                    {item.qualifyingPlayCount}
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                    {item.qualifyingPlayCount === 1 ? "Play" : "Plays"}
                  </p>
                </div>

                {item.spotifyUrl && (
                  <a
                    href={item.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg bg-[#1DB954]/10 hover:bg-[#1DB954]/20 border border-[#1DB954]/30 text-[#1DB954] text-xs font-semibold transition-colors min-h-[40px] min-w-[40px]"
                    title="Listen on Spotify"
                    aria-label={`Listen to ${item.songName} on Spotify`}
                  >
                    <SpotifyIcon className="h-4 w-4 fill-[#1DB954]" />
                    <span className="hidden md:inline">Spotify</span>
                    <ExternalLink className="hidden md:inline h-3 w-3 opacity-70" />
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="p-8 rounded-2xl border border-dashed border-zinc-700/60 bg-zinc-900/30 text-center space-y-2.5">
          <div className="h-11 w-11 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-500 flex items-center justify-center mx-auto">
            <Trophy className="h-5 w-5 text-zinc-600" />
          </div>
          <h4 className="text-sm sm:text-base font-bold text-zinc-200">
            No Qualifying Plays This Week
          </h4>
          <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
            Songs appear here once they&apos;ve played for at least 2 minutes on any host&apos;s stream this week.
          </p>
        </div>
      )}

      {/* Footer note */}
      <div className="pt-2 flex items-center justify-between text-[11px] text-zinc-500 border-t border-zinc-800/60">
        <span>Plays across every host on TheQueue</span>
        <span>120s Continuous Play Rule Enforced</span>
      </div>
    </Card>
  );
};
