/**
 * Real-database test of a Song Wars game from start to finish: settings,
 * battles drawn from the front of the line, voting rules, king of the hill,
 * points to an overall winner, ties and the vote timer.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database:
 *   TEST_DATABASE_URL=postgresql://.../thequeue_test npx vitest run src/__tests__/db
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { BattlesService } from "../../battles/battles.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Song Wars (real Postgres)", () => {
  let prisma: PrismaClient;
  let battles: BattlesService;
  const emitted: string[] = [];
  const ids = {
    hostUser: generateUuidV7(),
    hostProfile: generateUuidV7(),
    station: generateUuidV7(),
    session: generateUuidV7(),
  };
  const artists = [generateUuidV7(), generateUuidV7(), generateUuidV7(), generateUuidV7()];
  const voters = [generateUuidV7(), generateUuidV7(), generateUuidV7()];
  /** Queue entries in line order: one song per artist */
  const entries: string[] = [];

  const user = (id: string, name: string) => ({
    id,
    email: `${name}-${id}@test.local`,
    normalizedEmail: `${name}-${id}@test.local`,
    username: `${name}-${id.slice(-8)}`,
    normalizedUsername: `${name}-${id.slice(-8)}`,
    displayName: name,
    passwordHash: "x",
    accountStatus: "ACTIVE" as const,
  });

  async function addSong(artistId: string, songName: string, order: number) {
    const trackId = generateUuidV7();
    await prisma.track.create({
      data: {
        id: trackId,
        userId: artistId,
        songName,
        normalizedSongName: songName.toLowerCase(),
        sourceType: "UPLOADED_AUDIO",
        playbackCapability: "NATIVE_AUDIO",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
    const entryId = generateUuidV7();
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: artistId,
        sourceTrackId: trackId,
        liveSessionId: ids.session,
        isPriority: false,
        currentQueueStatus: "QUEUED",
        trackSnapshot: {
          create: {
            id: generateUuidV7(),
            artistName: `Artist ${order + 1}`,
            songName,
            explicitContent: false,
            sourceType: "UPLOADED_AUDIO",
            playbackCapability: "NATIVE_AUDIO",
            durationSeconds: 180,
          },
        },
        queueEntry: {
          create: { id: entryId, liveSessionId: ids.session, status: "QUEUED", priorityRank: 0, sortOrder: order + 1 },
        },
      },
    });
    return entryId;
  }

  async function currentBattle() {
    const state = await battles.getHostState(ids.hostUser, ids.session);
    if (!state.battle) throw new Error("No battle set up");
    return state.battle;
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    battles = new BattlesService(prisma, { emit: (_id: string, type: string) => emitted.push(type) } as any);

    await prisma.user.create({ data: user(ids.hostUser, "host") });
    for (const [i, id] of artists.entries()) await prisma.user.create({ data: user(id, `artist${i}`) });
    for (const [i, id] of voters.entries()) await prisma.user.create({ data: user(id, `voter${i}`) });
    await prisma.hostProfile.create({
      data: {
        id: ids.hostProfile,
        userId: ids.hostUser,
        publicHostName: "Battle Host",
        normalizedHostName: "battle host",
        country: "CA",
        hostSlug: `host-${ids.hostProfile.slice(-8)}`,
        normalizedHostSlug: `host-${ids.hostProfile.slice(-8)}`,
      },
    });
    await prisma.station.create({
      data: {
        id: ids.station,
        hostId: ids.hostProfile,
        stationName: "Battle Station",
        normalizedStationName: "battle station",
        slug: `station-${ids.station.slice(-8)}`,
      },
    });
    await prisma.liveSession.create({
      data: {
        id: ids.session,
        stationId: ids.station,
        hostId: ids.hostUser,
        status: "LIVE",
        liveTitle: "Song Wars night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    for (const [i, artistId] of artists.entries()) entries.push(await addSong(artistId, `Song ${i + 1}`, i));
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("is off until the host turns it on, then shows on the station", async () => {
    expect((await battles.getState(ids.session, null)).enabled).toBe(false);
    await expect(battles.startGame(ids.hostUser, ids.session)).rejects.toThrow(/Turn Song Wars on/);

    await battles.saveSettings(ids.station, {
      enabled: true,
      mode: "KING_OF_THE_HILL",
      pointsEnabled: true,
      pointsPerWin: 1,
      pointsToWin: 2,
      championSong: "SAME_SONG",
    });
    const state = await battles.getState(ids.session, null);
    expect(state.enabled).toBe(true);
    // No picture set by the host or the admin: the built-in design shows
    expect(state.imageUrl).toBeNull();
    expect(state.upNext.map((u) => u.songName)).toEqual(["Song 1", "Song 2"]);
  });

  it("only the host runs the game", async () => {
    await expect(battles.startGame(artists[0]!, ids.session)).rejects.toThrow();
  });

  it("plays king of the hill to a points winner", async () => {
    await battles.startGame(ids.hostUser, ids.session);
    await expect(battles.startGame(ids.hostUser, ids.session)).rejects.toThrow(/already running/);

    // Battle 1: the front two songs
    await battles.setupNext(ids.hostUser, ids.session);
    let battle = await currentBattle();
    expect([battle.sideA.entryId, battle.sideB.entryId]).toEqual([entries[0], entries[1]]);
    expect(battle.status).toBe("READY");

    // No votes before the host opens voting
    await expect(battles.vote(voters[0]!, ids.session, battle.id, "A")).rejects.toThrow(/closed/);
    await battles.startVoting(ids.hostUser, ids.session, battle.id);

    await expect(battles.vote(ids.hostUser, ids.session, battle.id, "A")).rejects.toThrow(/Hosts don't vote/);
    await expect(battles.vote(artists[0]!, ids.session, battle.id, "A")).rejects.toThrow(/own song/);

    await battles.vote(voters[0]!, ids.session, battle.id, "B");
    // Changing your mind replaces the vote, it doesn't add one
    await battles.vote(voters[0]!, ids.session, battle.id, "A");
    await battles.vote(voters[1]!, ids.session, battle.id, "A");
    await battles.vote(voters[2]!, ids.session, battle.id, "B");

    // Viewers don't see the count while voting is open (live counts are off)
    const viewerView = await battles.getState(ids.session, voters[0]!);
    expect(viewerView.battle?.sideA.votes).toBeNull();
    expect(viewerView.battle?.myVote).toBe("A");

    await battles.closeVotingNow(ids.hostUser, ids.session, battle.id);
    let state = await battles.getHostState(ids.hostUser, ids.session);
    expect(state.battle).toBeNull();
    expect(state.lastBattle?.winnerSide).toBe("A");
    expect(state.lastBattle?.sideA.votes).toBe(2);
    expect(state.lastBattle?.sideB.votes).toBe(1);
    expect(state.game?.championUserId).toBe(artists[0]);
    expect(state.game?.scoreboard[0]).toMatchObject({ userId: artists[0], points: 1 });

    // Battle 2: the champion defends with the same song against the next in line
    await battles.setupNext(ids.hostUser, ids.session);
    battle = await currentBattle();
    expect(battle.sideA.entryId).toBe(entries[0]);
    expect(battle.sideA.isChampion).toBe(true);
    expect(battle.sideB.entryId).toBe(entries[2]);

    await battles.startVoting(ids.hostUser, ids.session, battle.id);
    await battles.vote(voters[0]!, ids.session, battle.id, "A");
    await battles.closeVotingNow(ids.hostUser, ids.session, battle.id);

    // Two points wins the game
    state = await battles.getHostState(ids.hostUser, ids.session);
    expect(state.game?.status).toBe("FINISHED");
    expect(state.game?.winnerUserId).toBe(artists[0]);
    expect(state.game?.winnerName).toBe("Artist 1");
    expect(emitted).toContain("battle.updated");
  });

  it("lets the host pick the winner of a tie", async () => {
    await battles.saveSettings(ids.station, { mode: "HEAD_TO_HEAD", tieRule: "HOST_PICKS", pointsToWin: 0 });
    await battles.startGame(ids.hostUser, ids.session);
    await battles.setupNext(ids.hostUser, ids.session);
    const battle = await currentBattle();
    await battles.startVoting(ids.hostUser, ids.session, battle.id);
    await battles.vote(voters[0]!, ids.session, battle.id, "A");
    await battles.vote(voters[1]!, ids.session, battle.id, "B");
    await battles.closeVotingNow(ids.hostUser, ids.session, battle.id);

    let tied = await currentBattle();
    expect(tied.status).toBe("TIED");
    await battles.pickWinner(ids.hostUser, ids.session, battle.id, "B");
    const state = await battles.getHostState(ids.hostUser, ids.session);
    expect(state.lastBattle?.winnerSide).toBe("B");
    expect(state.lastBattle?.decidedBy).toBeTruthy();
    tied = state.lastBattle!;
    expect(tied.status).toBe("DECIDED");
  });

  it("closes voting by itself when the timer runs out", async () => {
    await battles.setupNext(ids.hostUser, ids.session);
    const battle = await currentBattle();
    await battles.startVoting(ids.hostUser, ids.session, battle.id);
    await battles.vote(voters[0]!, ids.session, battle.id, "B");
    await prisma.battle.update({ where: { id: battle.id }, data: { votingEndsAt: new Date(Date.now() - 1000) } });
    await expect(battles.vote(voters[1]!, ids.session, battle.id, "A")).rejects.toThrow(/closed/);

    const state = await battles.getState(ids.session, null);
    expect(state.battle).toBeNull();
    expect(state.lastBattle?.id).toBe(battle.id);
    expect(state.lastBattle?.winnerSide).toBe("B");
  });

  it("ending the game names the points leader", async () => {
    await battles.endGame(ids.hostUser, ids.session);
    const state = await battles.getState(ids.session, null);
    expect(state.game?.status).toBe("FINISHED");
    expect(state.game?.finishReason).toBe("HOST_ENDED");
    expect(state.game?.winnerUserId).toBeTruthy();
  });
});
