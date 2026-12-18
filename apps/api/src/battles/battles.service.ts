import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionStatus, QueueStatus } from "@platform/types";
import type {
  BattleBracketMatch,
  BattleCandidate,
  BattleGameView,
  BattleScore,
  BattleSettings,
  BattleSideName,
  BattleSideView,
  BattleState,
  BattleView,
  HostBattleState,
} from "@platform/types";
import {
  battleSettingsSchema,
  bracketView,
  decideVotes,
  nextBracketMatch,
  nextReign,
  parseBattleSettings,
  pickPair,
  pointsWinner,
  revoteSeconds,
  votePercents,
  type BracketMatchResult,
  type WaitingSong,
} from "@platform/validation";
import { ARTWORK_FILES_SELECT, pickArtworkKey } from "../common/artwork-key";
import { LiveSessionsEventService } from "../live-sessions/live-sessions-event.service";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { ImagesService } from "../storage/images.service";
import { SITE_CUSTOMIZATION_ID } from "../public/site-customization.service";

/** Station setting that holds the host's battle rules (JSON) */
export const BATTLE_SETTINGS_KEY = "battles.settings";

/** Songs waiting to be played: the pool battles pick from, front of the line first */
const WAITING = [QueueStatus.NEXT, QueueStatus.QUEUED];
const ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];
const OPEN_BATTLE = ["READY", "VOTING", "TIED"];

/** A side's song details, copied when the battle is set up */
interface SideSnapshot {
  entryId: string;
  songName: string;
  artistName: string;
  artworkKey: string | null;
  submitterUserId: string;
  submitterName: string;
  isChampion: boolean;
  reign: number;
}

const ENTRY_INCLUDE = {
  submission: {
    include: {
      trackSnapshot: true,
      submittingUser: { select: { displayName: true, username: true } },
      sourceTrack: {
        select: {
          songName: true,
          artworks: { orderBy: { createdAt: "desc" as const }, take: 5, select: ARTWORK_FILES_SELECT },
        },
      },
    },
  },
} as const;

function sideOf(entry: any, extra: { isChampion?: boolean; reign?: number } = {}): SideSnapshot {
  const sub = entry.submission;
  const snap = sub?.trackSnapshot;
  return {
    entryId: entry.id,
    songName: snap?.songName || sub?.sourceTrack?.songName || "Untitled Track",
    artistName: snap?.artistName || "Unknown Artist",
    artworkKey: pickArtworkKey(snap?.artworkS3Key, sub?.sourceTrack?.artworks ?? []),
    submitterUserId: sub?.submittingUserId,
    submitterName: sub?.submittingUser?.displayName || sub?.submittingUser?.username || "Listener",
    isChampion: Boolean(extra.isChampion),
    reign: extra.reign ?? 0,
  };
}

@Injectable()
export class BattlesService {
  private readonly logger = new Logger(BattlesService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: LiveSessionsEventService,
    @Optional() private readonly liveSessions?: LiveSessionsService,
    @Optional() private readonly images?: ImagesService,
  ) {}

  // ── Settings ─────────────────────────────────────────────────────────

  async getSettings(stationId: string): Promise<BattleSettings> {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: BATTLE_SETTINGS_KEY } },
    });
    return parseBattleSettings(row?.value ?? null) as BattleSettings;
  }

  async saveSettings(stationId: string, patch: Partial<BattleSettings>, userId?: string): Promise<BattleSettings> {
    const current = await this.getSettings(stationId);
    // The Song Wars picture has to be one this host uploaded for it
    if (patch.imageKey !== undefined && patch.imageKey !== current.imageKey) {
      if (patch.imageKey && (!this.images || !userId)) throw new BadRequestException("Pictures can't be saved right now");
      patch = { ...patch, imageKey: patch.imageKey ? await this.images.assertOwnedImage(userId, "song-wars", patch.imageKey) : null };
    }
    const merged = battleSettingsSchema.safeParse({ ...current, ...patch });
    if (!merged.success) {
      throw new BadRequestException(merged.error.issues[0]?.message ?? "Those Song Wars settings aren't valid");
    }
    const value = JSON.stringify(merged.data);
    await this.prisma.stationSetting.upsert({
      where: { stationId_key: { stationId, key: BATTLE_SETTINGS_KEY } },
      create: { id: generateUuidV7(), stationId, key: BATTLE_SETTINGS_KEY, value },
      update: { value },
    });
    // Viewers' battle card appears or goes away with the switch
    const live = await this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: ON_AIR } },
      select: { id: true },
    });
    if (live) this.changed(live.id);
    return merged.data as BattleSettings;
  }

  // ── Reading ──────────────────────────────────────────────────────────

  /** The site's default Song Wars picture (set by the admin), or null */
  async defaultImageUrl(): Promise<string | null> {
    const row = await this.prisma.siteCustomization.findUnique({
      where: { id: SITE_CUSTOMIZATION_ID },
      select: { songWarsImageUrl: true },
    });
    return row?.songWarsImageUrl ?? null;
  }

  /** The picture stations show while Song Wars is on: the host's own, else the site default */
  private async imageUrlFor(settings: BattleSettings): Promise<string | null> {
    if (settings.imageKey) return this.images?.urlFor(settings.imageKey) ?? `/api/v1/media/image/${settings.imageKey}`;
    return this.defaultImageUrl();
  }

  /** What viewers see on the station page and the stream overlay */
  async getState(liveSessionId: string, viewerId?: string | null): Promise<BattleState> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveSessionId },
      select: { id: true, stationId: true, status: true, station: { select: { showArtworkPublicly: true } } },
    });
    if (!session) throw new NotFoundException("Live session not found");
    await this.closeExpired(liveSessionId);
    const settings = await this.getSettings(session.stationId);
    return this.buildState(session, settings, viewerId ?? null, false);
  }

  /** What the host sees: viewers' view plus the rules and the songs to swap in */
  async getHostState(userId: string, liveSessionId: string): Promise<HostBattleState> {
    const session = await this.requireHost(userId, liveSessionId);
    await this.closeExpired(liveSessionId);
    const settings = await this.getSettings(session.stationId);
    const state = await this.buildState({ ...session, station: { showArtworkPublicly: true } }, settings, userId, true);

    const pool = await this.prisma.queueEntry.findMany({
      where: { liveSessionId, status: { in: [...WAITING, QueueStatus.PLAYING] } },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      take: 60,
      include: ENTRY_INCLUDE,
    });
    const candidates: BattleCandidate[] = pool
      .sort((x, y) => Number(y.status === QueueStatus.PLAYING) - Number(x.status === QueueStatus.PLAYING))
      .map((e) => {
        const s = sideOf(e);
        return { entryId: e.id, songName: s.songName, artistName: s.artistName, submitterName: s.submitterName, status: e.status };
      });

    let sideStatus: HostBattleState["sideStatus"] = { A: null, B: null };
    if (state.battle) {
      const rows = await this.prisma.queueEntry.findMany({
        where: { id: { in: [state.battle.sideA.entryId, state.battle.sideB.entryId] } },
        select: { id: true, status: true },
      });
      const statusOf = (id: string) => rows.find((r) => r.id === id)?.status ?? null;
      sideStatus = { A: statusOf(state.battle.sideA.entryId), B: statusOf(state.battle.sideB.entryId) };
    }

    return { ...state, settings, candidates, sideStatus, defaultImageUrl: await this.defaultImageUrl() };
  }

  private async buildState(
    session: { id: string; stationId: string; status: string; station?: { showArtworkPublicly: boolean } | null },
    settings: BattleSettings,
    viewerId: string | null,
    isHost: boolean,
  ): Promise<BattleState> {
    const onAir = (ON_AIR as string[]).includes(session.status);
    const imageUrl = settings.enabled ? await this.imageUrlFor(settings) : null;
    const empty: BattleState = { enabled: settings.enabled && onAir, imageUrl, game: null, battle: null, lastBattle: null, upNext: [] };
    if (!onAir) return empty;

    // The game in play, or the one that just finished (to show its winner)
    const game = await this.prisma.battleGame.findFirst({
      where: { liveSessionId: session.id },
      orderBy: { startedAt: "desc" },
      include: { battles: { orderBy: { round: "asc" } } },
    });
    if (!game) return { ...empty, upNext: settings.enabled ? await this.upNext(session.id, []) : [] };

    const gameSettings = parseBattleSettings(game.settings) as BattleSettings;
    const showArt = session.station?.showArtworkPublicly ?? true;
    const current = game.battles.filter((b) => OPEN_BATTLE.includes(b.status)).pop() ?? null;
    const last = game.battles.filter((b) => b.status === "DECIDED").pop() ?? null;

    const myVotes = viewerId
      ? await this.prisma.battleVote.findMany({
          where: { userId: viewerId, battleId: { in: [current?.id, last?.id].filter(Boolean) as string[] } },
          select: { battleId: true, side: true },
        })
      : [];

    const toView = async (b: (typeof game.battles)[number]): Promise<BattleView> => {
      let votesA = b.votesA;
      let votesB = b.votesB;
      const open = b.status === "VOTING";
      if (open) {
        const counts = await this.prisma.battleVote.groupBy({ by: ["side"], where: { battleId: b.id }, _count: { _all: true } });
        votesA = counts.find((c) => c.side === "A")?._count._all ?? 0;
        votesB = counts.find((c) => c.side === "B")?._count._all ?? 0;
      }
      const showCounts = isHost || !open || gameSettings.showLiveCounts || b.status === "READY";
      const pct = votePercents(votesA, votesB);
      const side = (raw: unknown, votes: number, percent: number): BattleSideView => {
        const s = raw as SideSnapshot;
        return {
          entryId: s.entryId,
          songName: s.songName,
          artistName: s.artistName,
          artworkKey: showArt ? s.artworkKey : null,
          submitterUserId: s.submitterUserId,
          submitterName: s.submitterName,
          isChampion: Boolean(s.isChampion),
          reign: s.reign ?? 0,
          votes: showCounts ? votes : null,
          percent: showCounts ? percent : null,
        };
      };
      const mine = myVotes.find((v) => v.battleId === b.id)?.side;
      return {
        id: b.id,
        round: b.round,
        bracketRound: b.bracketRound,
        bracketSlot: b.bracketSlot,
        status: b.status as BattleView["status"],
        votingStartedAt: b.votingStartedAt?.toISOString() ?? null,
        votingEndsAt: b.votingEndsAt?.toISOString() ?? null,
        serverNow: new Date().toISOString(),
        revotes: b.revotes,
        sideA: side(b.sideA, votesA, pct.a),
        sideB: side(b.sideB, votesB, pct.b),
        winnerSide: (b.winnerSide as BattleSideName | null) ?? null,
        decidedBy: b.decidedBy,
        pointsAwarded: b.pointsAwarded,
        totalVotes: showCounts ? votesA + votesB : null,
        myVote: mine === "A" || mine === "B" ? mine : null,
      };
    };

    const used = this.usedEntryIds(game, gameSettings);
    const gameView: BattleGameView = {
      id: game.id,
      mode: game.mode as BattleGameView["mode"],
      status: game.status as BattleGameView["status"],
      settings: gameSettings,
      championUserId: game.championUserId,
      championName: game.championUserId ? this.championName(game) : null,
      championReign: game.championReign,
      winnerUserId: game.winnerUserId,
      winnerName: game.winnerName,
      finishReason: game.finishReason,
      startedAt: game.startedAt.toISOString(),
      endedAt: game.endedAt?.toISOString() ?? null,
      scoreboard: this.scoreboard(game.battles),
      bracket: game.mode === "TOURNAMENT" ? this.bracketFor(game, gameSettings) : null,
      battlesPlayed: game.battles.filter((b) => b.status === "DECIDED").length,
    };

    return {
      enabled: settings.enabled,
      imageUrl,
      game: gameView,
      battle: current ? await toView(current) : null,
      lastBattle: last ? await toView(last) : null,
      upNext: game.status === "ACTIVE" && game.mode !== "TOURNAMENT" ? await this.upNext(session.id, used) : [],
    };
  }

  private championName(game: { championEntryId: string | null; championUserId: string | null; battles: any[] }) {
    for (const b of [...game.battles].reverse()) {
      for (const raw of [b.sideA, b.sideB]) {
        const s = raw as SideSnapshot;
        if (s.submitterUserId === game.championUserId) return s.artistName;
      }
    }
    return null;
  }

  private scoreboard(battles: any[]): BattleScore[] {
    const byUser = new Map<string, BattleScore>();
    for (const b of battles) {
      if (b.status !== "DECIDED" || !b.winnerUserId) continue;
      const side = (b.winnerSide === "A" ? b.sideA : b.sideB) as SideSnapshot;
      const row = byUser.get(b.winnerUserId) ?? { userId: b.winnerUserId, name: side.artistName, points: 0, wins: 0 };
      row.points += b.pointsAwarded;
      row.wins += 1;
      row.name = side.artistName;
      byUser.set(b.winnerUserId, row);
    }
    return [...byUser.values()].sort((x, y) => y.points - x.points || y.wins - x.wins).slice(0, 10);
  }

  private bracketResults(game: { battles: any[] }): BracketMatchResult[] {
    return game.battles
      .filter((b) => b.bracketRound != null && b.status !== "CANCELLED")
      .map((b) => ({
        round: b.bracketRound,
        slot: b.bracketSlot,
        a: 0,
        b: 0,
        winner: b.status === "DECIDED" ? (b.winnerSide as BattleSideName) : null,
      }));
  }

  private bracketFor(game: { bracketEntryIds: unknown; battles: any[] }, settings: BattleSettings): BattleBracketMatch[][] | null {
    const seeds = Array.isArray(game.bracketEntryIds) ? (game.bracketEntryIds as string[]) : null;
    if (!seeds) return null;
    // Names for each seed from the battles they've been in (filled in as the bracket plays)
    const names = new Map<string, { name: string; songName: string }>();
    for (const b of game.battles) {
      for (const raw of [b.sideA, b.sideB]) {
        const s = raw as SideSnapshot;
        names.set(s.entryId, { name: s.artistName, songName: s.songName });
      }
    }
    const seedSide = (i: number | null) => {
      if (i == null) return null;
      const id = seeds[i];
      return (id && names.get(id)) || { name: `Seed ${i + 1}`, songName: "" };
    };
    return bracketView(settings.bracketSize, this.bracketResults(game)).map((round) =>
      round.map((m) => ({ round: m.round, slot: m.slot, sideA: seedSide(m.a), sideB: seedSide(m.b), winnerSide: m.winner })),
    );
  }

  /**
   * Songs that already battled in this game and shouldn't be picked again.
   * Losers sent back in line get another try.
   */
  private usedEntryIds(game: { battles: any[] }, settings: BattleSettings): string[] {
    const used: string[] = [];
    for (const b of game.battles) {
      if (b.status === "CANCELLED") continue;
      const loser = b.status === "DECIDED" ? (b.winnerSide === "A" ? b.sideBEntryId : b.sideAEntryId) : null;
      for (const id of [b.sideAEntryId, b.sideBEntryId]) {
        if (id === loser && settings.loserOutcome === "BACK_OF_LINE") continue;
        used.push(id);
      }
    }
    return used;
  }

  private async waiting(liveSessionId: string) {
    const rows = await this.prisma.queueEntry.findMany({
      where: { liveSessionId, status: { in: WAITING } },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      take: 200,
      select: { id: true, status: true, submission: { select: { submittingUserId: true } } },
    });
    // "Up next" (moved there by the host) goes first, as it does in the player
    rows.sort((x, y) => Number(y.status === QueueStatus.NEXT) - Number(x.status === QueueStatus.NEXT));
    return rows.map((r) => ({ entryId: r.id, submitterKey: r.submission.submittingUserId }));
  }

  private async upNext(liveSessionId: string, used: string[]) {
    const pool = (await this.waiting(liveSessionId)).filter((w) => !used.includes(w.entryId)).slice(0, 2);
    if (!pool.length) return [];
    const rows = await this.prisma.queueEntry.findMany({
      where: { id: { in: pool.map((p) => p.entryId) } },
      include: { submission: { include: { trackSnapshot: true } } },
    });
    return pool.map((p) => {
      const snap = rows.find((r) => r.id === p.entryId)?.submission.trackSnapshot;
      return { songName: snap?.songName || "Untitled Track", artistName: snap?.artistName || "Unknown Artist" };
    });
  }

  // ── Host actions ─────────────────────────────────────────────────────

  private async requireHost(userId: string, liveSessionId: string) {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveSessionId },
      select: { id: true, hostId: true, stationId: true, status: true },
    });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    return session;
  }

  private requireOnAir(session: { status: string }) {
    if (!(ON_AIR as string[]).includes(session.status)) {
      throw new ConflictException("Song Wars runs while you're live");
    }
  }

  private async activeGame(tx: any, liveSessionId: string) {
    const rows: { id: string }[] = await tx.$queryRaw`
      SELECT id FROM "battle_games" WHERE "liveSessionId" = ${liveSessionId}::uuid AND status = 'ACTIVE' FOR UPDATE
    `;
    if (!rows.length) return null;
    return tx.battleGame.findUnique({ where: { id: rows[0].id }, include: { battles: { orderBy: { round: "asc" } } } });
  }

  async startGame(userId: string, liveSessionId: string) {
    const session = await this.requireHost(userId, liveSessionId);
    this.requireOnAir(session);
    const settings = await this.getSettings(session.stationId);
    if (!settings.enabled) throw new BadRequestException("Turn Song Wars on first");

    const result = await this.prisma.$transaction(async (tx) => {
      if (await this.activeGame(tx, liveSessionId)) throw new ConflictException("A Song Wars game is already running. End it to start a new one.");
      return tx.battleGame.create({
        data: {
          id: generateUuidV7(),
          liveSessionId,
          stationId: session.stationId,
          mode: settings.mode,
          settings: settings as any,
        },
      });
    });
    this.changed(liveSessionId);
    return { success: true, gameId: result.id };
  }

  async endGame(userId: string, liveSessionId: string) {
    await this.requireHost(userId, liveSessionId);
    await this.prisma.$transaction(async (tx) => {
      const game = await this.activeGame(tx, liveSessionId);
      if (!game) throw new ConflictException("No Song Wars game is running");
      await tx.battle.updateMany({ where: { gameId: game.id, status: { in: OPEN_BATTLE as any } }, data: { status: "CANCELLED" } });
      // Ended by the host: the points leader (if any) takes the game
      const leader = this.scoreboard(game.battles)[0];
      await tx.battleGame.update({
        where: { id: game.id },
        data: {
          status: "FINISHED",
          endedAt: new Date(),
          finishReason: "HOST_ENDED",
          winnerUserId: leader && leader.points > 0 ? leader.userId : null,
          winnerName: leader && leader.points > 0 ? leader.name : null,
        },
      });
    });
    this.changed(liveSessionId);
    return { success: true };
  }

  /** Sets up the next battle from the front of the line, by the game's mode */
  async setupNext(userId: string, liveSessionId: string, opts: { vacateChampion?: boolean } = {}) {
    const session = await this.requireHost(userId, liveSessionId);
    this.requireOnAir(session);

    const battleId = await this.prisma.$transaction(async (tx) => {
      const game = await this.activeGame(tx, liveSessionId);
      if (!game) throw new ConflictException("Start a Song Wars game first");
      if (game.battles.some((b: any) => OPEN_BATTLE.includes(b.status))) {
        throw new ConflictException("Finish or cancel the current battle first");
      }
      const settings = parseBattleSettings(game.settings) as BattleSettings;
      const used = new Set(this.usedEntryIds(game, settings));
      const waiting = await this.waiting(liveSessionId);
      const round = (game.battles[game.battles.length - 1]?.round ?? 0) + 1;

      let aId: string;
      let bId: string;
      let aExtra: { isChampion?: boolean; reign?: number } = {};
      let bracket: { round: number; slot: number } | null = null;

      if (game.mode === "TOURNAMENT") {
        let seeds = Array.isArray(game.bracketEntryIds) ? (game.bracketEntryIds as string[]) : null;
        if (!seeds) {
          const fresh = waiting.filter((w) => !used.has(w.entryId));
          if (fresh.length < settings.bracketSize) {
            throw new ConflictException(
              `A ${settings.bracketSize}-song bracket needs ${settings.bracketSize} songs waiting (there are ${fresh.length}). Pick a smaller bracket in the Song Wars rules or wait for more songs.`,
            );
          }
          seeds = fresh.slice(0, settings.bracketSize).map((w) => w.entryId);
          await tx.battleGame.update({ where: { id: game.id }, data: { bracketEntryIds: seeds } });
        }
        const next = nextBracketMatch(settings.bracketSize, this.bracketResults(game));
        if (!next) throw new ConflictException("Decide the current match first");
        if ("done" in next) throw new ConflictException("The tournament is over");
        aId = seeds[next.a]!;
        bId = seeds[next.b]!;
        bracket = { round: next.round, slot: next.slot };
      } else {
        let fixedA: WaitingSong | null = null;
        if (game.mode === "KING_OF_THE_HILL" && game.championUserId && !opts.vacateChampion) {
          if (settings.championSong === "SAME_SONG" && game.championEntryId) {
            fixedA = { entryId: game.championEntryId, submitterKey: game.championUserId };
          } else {
            const theirs = waiting.find((w) => w.submitterKey === game.championUserId && !used.has(w.entryId));
            if (!theirs) {
              throw new ConflictException(
                "The champion hasn't sent a new song yet. Wait for it, or let the crown go and start fresh.",
              );
            }
            fixedA = theirs;
          }
          aExtra = { isChampion: true, reign: game.championReign };
        }
        if (game.mode === "KING_OF_THE_HILL" && game.championUserId && opts.vacateChampion) {
          await tx.battleGame.update({
            where: { id: game.id },
            data: { championUserId: null, championEntryId: null, championReign: 0 },
          });
        }
        const pair = pickPair(waiting, used, fixedA);
        if (!pair) {
          throw new ConflictException(
            fixedA ? "No challenger is waiting in line yet" : "There need to be two songs waiting in line for a battle",
          );
        }
        aId = pair.a.entryId;
        bId = pair.b.entryId;
      }

      const entries = await tx.queueEntry.findMany({ where: { id: { in: [aId, bId] } }, include: ENTRY_INCLUDE });
      const a = entries.find((e: any) => e.id === aId);
      const b = entries.find((e: any) => e.id === bId);
      if (!a || !b) throw new ConflictException("Those songs are no longer in the queue");

      const created = await tx.battle.create({
        data: {
          id: generateUuidV7(),
          gameId: game.id,
          liveSessionId,
          round,
          bracketRound: bracket?.round ?? null,
          bracketSlot: bracket?.slot ?? null,
          sideAEntryId: aId,
          sideBEntryId: bId,
          sideA: sideOf(a, aExtra) as any,
          sideB: sideOf(b) as any,
        },
      });
      return created.id;
    });
    this.changed(liveSessionId);
    return { success: true, battleId };
  }

  /** Swap a song in a battle that hasn't started voting: a chosen song, or the next one in line */
  async swapSide(userId: string, liveSessionId: string, battleId: string, side: BattleSideName, entryId?: string) {
    await this.requireHost(userId, liveSessionId);
    await this.prisma.$transaction(async (tx) => {
      const battle = await this.lockBattle(tx, battleId, liveSessionId);
      if (battle.status !== "READY") throw new ConflictException("Songs can only be swapped before voting starts");
      const game = await tx.battleGame.findUnique({ where: { id: battle.gameId }, include: { battles: true } });
      if (game.mode === "TOURNAMENT") throw new ConflictException("Tournament matches follow the bracket");
      const other = side === "A" ? battle.sideBEntryId : battle.sideAEntryId;
      let pick = entryId;
      if (!pick) {
        const settings = parseBattleSettings(game.settings) as BattleSettings;
        const used = new Set(this.usedEntryIds(game, settings));
        const next = (await this.waiting(liveSessionId)).find((w) => !used.has(w.entryId) && w.entryId !== other);
        if (!next) throw new ConflictException("No other song is waiting in line");
        pick = next.entryId;
      }
      if (pick === other) throw new BadRequestException("That song is already in this battle");
      const entry = await tx.queueEntry.findUnique({ where: { id: pick }, include: ENTRY_INCLUDE });
      if (!entry || entry.liveSessionId !== liveSessionId) throw new NotFoundException("That song isn't in this live's queue");
      const snapshot = sideOf(entry);
      await tx.battle.update({
        where: { id: battleId },
        data: side === "A" ? { sideAEntryId: pick, sideA: snapshot as any } : { sideBEntryId: pick, sideB: snapshot as any },
      });
    });
    this.changed(liveSessionId);
    return { success: true };
  }

  async startVoting(userId: string, liveSessionId: string, battleId: string) {
    const session = await this.requireHost(userId, liveSessionId);
    this.requireOnAir(session);
    await this.prisma.$transaction(async (tx) => {
      const battle = await this.lockBattle(tx, battleId, liveSessionId);
      if (battle.status !== "READY") throw new ConflictException("Voting already started for this battle");
      const game = await tx.battleGame.findUnique({ where: { id: battle.gameId } });
      const settings = parseBattleSettings(game.settings) as BattleSettings;
      const now = new Date();
      await tx.battle.update({
        where: { id: battleId },
        data: { status: "VOTING", votingStartedAt: now, votingEndsAt: new Date(now.getTime() + settings.voteSeconds * 1000) },
      });
    });
    this.changed(liveSessionId);
    return { success: true };
  }

  /** The host closes voting early */
  async closeVotingNow(userId: string, liveSessionId: string, battleId: string) {
    await this.requireHost(userId, liveSessionId);
    const battle = await this.prisma.battle.findUnique({ where: { id: battleId } });
    if (!battle || battle.liveSessionId !== liveSessionId) throw new NotFoundException("Battle not found");
    if (battle.status !== "VOTING") throw new ConflictException("Voting isn't open");
    await this.closeVoting(battleId, userId, true);
    return { success: true };
  }

  /** The host picks the winner of a tied battle */
  async pickWinner(userId: string, liveSessionId: string, battleId: string, side: BattleSideName) {
    await this.requireHost(userId, liveSessionId);
    let backInLine: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const battle = await this.lockBattle(tx, battleId, liveSessionId);
      if (battle.status !== "TIED") throw new ConflictException("The host picks only when the votes are level");
      backInLine = await this.decide(tx, battle, side, "HOST");
    });
    await this.afterDecision(userId, liveSessionId, backInLine);
    return { success: true };
  }

  async cancelBattle(userId: string, liveSessionId: string, battleId: string) {
    await this.requireHost(userId, liveSessionId);
    await this.prisma.$transaction(async (tx) => {
      const battle = await this.lockBattle(tx, battleId, liveSessionId);
      if (!OPEN_BATTLE.includes(battle.status)) throw new ConflictException("This battle is already over");
      await tx.battle.update({ where: { id: battleId }, data: { status: "CANCELLED" } });
      await tx.battleVote.deleteMany({ where: { battleId } });
    });
    this.changed(liveSessionId);
    return { success: true };
  }

  // ── Voting ───────────────────────────────────────────────────────────

  async vote(userId: string, liveSessionId: string, battleId: string, side: BattleSideName) {
    const battle = await this.prisma.battle.findUnique({
      where: { id: battleId },
      include: { game: { select: { settings: true } } },
    });
    if (!battle || battle.liveSessionId !== liveSessionId) throw new NotFoundException("Battle not found");
    if (battle.status !== "VOTING" || !battle.votingEndsAt || battle.votingEndsAt.getTime() <= Date.now()) {
      throw new ConflictException("Voting is closed for this battle");
    }
    const session = await this.prisma.liveSession.findUnique({ where: { id: liveSessionId }, select: { hostId: true } });
    if (session?.hostId === userId) throw new ForbiddenException("Hosts don't vote in their own battles");
    const settings = parseBattleSettings(battle.game.settings) as BattleSettings;
    if (!settings.allowSelfVote) {
      const a = battle.sideA as unknown as SideSnapshot;
      const b = battle.sideB as unknown as SideSnapshot;
      if (a.submitterUserId === userId || b.submitterUserId === userId) {
        throw new ForbiddenException("Artists can't vote in a battle with their own song");
      }
    }
    await this.prisma.battleVote.upsert({
      where: { battleId_userId: { battleId, userId } },
      create: { id: generateUuidV7(), battleId, userId, side },
      update: { side },
    });
    // Live counts: tell everyone a vote came in
    this.changed(liveSessionId);
    return { success: true, side };
  }

  /** Closes every battle in this live whose voting time is up (called on reads) */
  private async closeExpired(liveSessionId: string) {
    const due = await this.prisma.battle.findMany({
      where: { liveSessionId, status: "VOTING", votingEndsAt: { lte: new Date() } },
      select: { id: true },
    });
    for (const b of due) await this.closeVoting(b.id, null, false).catch(() => {});
  }

  /** Every few seconds: close voting that has run out, so results appear on their own */
  @Interval(5000)
  async sweep() {
    try {
      const due = await this.prisma.battle.findMany({
        where: { status: "VOTING", votingEndsAt: { lte: new Date() } },
        select: { id: true },
        take: 50,
      });
      for (const b of due) await this.closeVoting(b.id, null, false).catch(() => {});
    } catch (err) {
      this.logger.warn(`Battle sweep failed: ${(err as Error).message}`);
    }
  }

  /**
   * Counts the votes and decides the battle. Safe to call more than once and
   * from several servers: only the first call for an open battle does anything.
   */
  async closeVoting(battleId: string, actingUserId: string | null, early: boolean) {
    let liveSessionId: string | null = null;
    let backInLine: string | null = null;
    let hostId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT id FROM "battles" WHERE id = ${battleId}::uuid FOR UPDATE`;
      if (!rows.length) return;
      const battle = await tx.battle.findUnique({ where: { id: battleId }, include: { game: true } });
      if (!battle || battle.status !== "VOTING") return;
      if (!early && battle.votingEndsAt && battle.votingEndsAt.getTime() > Date.now()) return;
      liveSessionId = battle.liveSessionId;
      const session = await tx.liveSession.findUnique({ where: { id: battle.liveSessionId }, select: { hostId: true } });
      hostId = session?.hostId ?? null;

      const counts = await tx.battleVote.groupBy({ by: ["side"], where: { battleId }, _count: { _all: true } });
      const votesA = counts.find((c: any) => c.side === "A")?._count._all ?? 0;
      const votesB = counts.find((c: any) => c.side === "B")?._count._all ?? 0;
      const settings = parseBattleSettings(battle.game.settings) as BattleSettings;
      const championSide = (battle.sideA as any)?.isChampion ? "A" : (battle.sideB as any)?.isChampion ? "B" : null;
      const outcome = decideVotes({
        votesA,
        votesB,
        tieRule: settings.tieRule,
        championSide,
        revotesSoFar: battle.revotes,
      });

      if (outcome.revote) {
        const now = new Date();
        await tx.battleVote.deleteMany({ where: { battleId } });
        await tx.battle.update({
          where: { id: battleId },
          data: {
            revotes: { increment: 1 },
            votingStartedAt: now,
            votingEndsAt: new Date(now.getTime() + revoteSeconds(settings.voteSeconds) * 1000),
          },
        });
        return;
      }
      await tx.battle.update({ where: { id: battleId }, data: { votesA, votesB } });
      if (!outcome.winnerSide) {
        await tx.battle.update({ where: { id: battleId }, data: { status: "TIED" } });
        return;
      }
      backInLine = await this.decide(tx, { ...battle, votesA, votesB }, outcome.winnerSide, outcome.decidedBy ?? "VOTES");
    });
    if (liveSessionId) await this.afterDecision(actingUserId ?? hostId, liveSessionId, backInLine);
  }

  /**
   * Records the winner and applies the game's rules: points, the champion's
   * crown, the bracket, and the overall game winner. Returns the loser's
   * queue entry when it goes back in line (done after the transaction).
   */
  private async decide(tx: any, battle: any, winnerSide: BattleSideName, decidedBy: string): Promise<string | null> {
    const game = await tx.battleGame.findUnique({ where: { id: battle.gameId }, include: { battles: true } });
    const settings = parseBattleSettings(game.settings) as BattleSettings;
    const winner = (winnerSide === "A" ? battle.sideA : battle.sideB) as SideSnapshot;
    const loserEntryId = winnerSide === "A" ? battle.sideBEntryId : battle.sideAEntryId;
    const points = settings.pointsEnabled ? settings.pointsPerWin : 0;

    await tx.battle.update({
      where: { id: battle.id },
      data: {
        status: "DECIDED",
        winnerSide,
        winnerUserId: winner.submitterUserId,
        decidedBy,
        pointsAwarded: points,
        decidedAt: new Date(),
      },
    });

    const gameUpdate: Record<string, unknown> = {};
    if (game.mode === "KING_OF_THE_HILL") {
      const reign = nextReign({
        currentChampionKey: game.championUserId,
        currentReign: game.championReign,
        winnerKey: winner.submitterUserId,
        maxReign: settings.maxReign,
      });
      gameUpdate.championUserId = reign.championKey;
      gameUpdate.championEntryId = reign.championKey ? winner.entryId : null;
      gameUpdate.championReign = reign.championKey ? reign.reign : 0;
    }

    // Overall winner: points target, or the tournament final
    const decided = game.battles.map((b: any) =>
      b.id === battle.id ? { ...b, status: "DECIDED", winnerSide, winnerUserId: winner.submitterUserId, pointsAwarded: points } : b,
    );
    let finish: { userId: string; name: string; reason: string } | null = null;
    if (game.mode === "TOURNAMENT") {
      const next = nextBracketMatch(settings.bracketSize, this.bracketResults({ battles: decided }));
      if (next && "done" in next) finish = { userId: winner.submitterUserId, name: winner.artistName, reason: "TOURNAMENT_FINAL" };
    }
    if (!finish && settings.pointsEnabled) {
      const board = this.scoreboard(decided);
      const key = pointsWinner(board.map((r) => ({ key: r.userId, points: r.points })), settings.pointsToWin);
      const row = key ? board.find((r) => r.userId === key) : null;
      if (row) finish = { userId: row.userId, name: row.name, reason: "POINTS_TARGET" };
    }
    if (finish) {
      Object.assign(gameUpdate, {
        status: "FINISHED",
        endedAt: new Date(),
        winnerUserId: finish.userId,
        winnerName: finish.name,
        finishReason: finish.reason,
      });
    }
    if (Object.keys(gameUpdate).length) {
      await tx.battleGame.update({ where: { id: game.id }, data: gameUpdate });
    }
    return settings.loserOutcome === "BACK_OF_LINE" ? loserEntryId : null;
  }

  private async afterDecision(hostUserId: string | null, liveSessionId: string, backInLine: string | null) {
    if (backInLine && hostUserId && this.liveSessions) {
      // Only songs already played go back in line; one still waiting stays where it is
      const entry = await this.prisma.queueEntry.findUnique({ where: { id: backInLine }, select: { status: true } });
      const played = [QueueStatus.MOVED_TO_HISTORY, QueueStatus.COMPLETED, QueueStatus.SKIPPED] as string[];
      if (entry && played.includes(entry.status)) {
        await this.liveSessions.requeueFromHistory(hostUserId, liveSessionId, backInLine).catch((err) => {
          this.logger.warn(`Couldn't put the losing song back in line: ${(err as Error).message}`);
        });
      }
    }
    this.changed(liveSessionId);
  }

  private async lockBattle(tx: any, battleId: string, liveSessionId: string) {
    const rows: { id: string }[] = await tx.$queryRaw`SELECT id FROM "battles" WHERE id = ${battleId}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("Battle not found");
    const battle = await tx.battle.findUnique({ where: { id: battleId } });
    if (!battle || battle.liveSessionId !== liveSessionId) throw new NotFoundException("Battle not found");
    return battle;
  }

  private changed(liveSessionId: string) {
    this.events.emit(liveSessionId, "battle.updated", { at: new Date().toISOString() });
  }
}
