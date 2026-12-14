import { describe, it, expect, vi, beforeEach } from "vitest";
import { SubmissionsService } from "../submissions.service";

const baseSub = (over: any = {}) => ({
  id: "sub_1",
  submittingUserId: "u_artist",
  sourceTrackId: "trk_old",
  liveSessionId: "ls_1",
  artistIdentity: { userId: "u_artist", deletedAt: null },
  queueEntry: { id: "qe_1", status: "QUEUED" },
  trackSnapshot: { songName: "Old Song", userProvidedHostNote: "hi host" },
  liveSession: { id: "ls_1", stationId: "st_1", station: { maxTrackDurationSeconds: 600, explicitContentAllowed: false } },
  ...over,
});

const track = (over: any = {}) => ({
  id: "trk_new",
  userId: "u_artist",
  deletedAt: null,
  processingState: "READY",
  songName: "New Song",
  albumName: null,
  explicitContent: false,
  releaseDate: null,
  sourceType: "UPLOAD",
  playbackCapability: "STREAMABLE",
  durationSeconds: 200,
  artistIdentityId: "ai_1",
  artistIdentity: { artistName: "Nova Lights", deletedAt: null },
  artworks: [{ masterObjectKey: "art/new.jpg" }],
  mediaVersions: [{ id: "mv_1", storageStatus: "AVAILABLE" }],
  externalSources: [],
  ...over,
});

describe("Artists changing a waiting song", () => {
  let prisma: any;
  let images: any;
  let events: any;
  let service: SubmissionsService;

  beforeEach(() => {
    prisma = {
      submission: { findUnique: vi.fn().mockResolvedValue(baseSub()), update: vi.fn() },
      track: { findUnique: vi.fn().mockResolvedValue(track()) },
      queueEntry: { findFirst: vi.fn().mockResolvedValue(null) },
      submissionTrackSnapshot: { update: vi.fn(), create: vi.fn() },
      liveSession: { update: vi.fn().mockResolvedValue({ queueRevision: 9 }), findUnique: vi.fn() },
      queueEvent: { create: vi.fn(), findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };
    images = { assertOwnedImage: vi.fn(async (_u: string, _p: string, k: string) => k) };
    events = { emit: vi.fn() };
    service = new SubmissionsService(prisma, {} as any, {} as any, {} as any, {} as any, images, events);
  });

  it("swaps the song, keeps the host note, brings the new artwork, and flags it for the host", async () => {
    const res = await service.swapSong("u_artist", "sub_1", "trk_new");
    expect(res).toMatchObject({ success: true, songName: "New Song", artistName: "Nova Lights" });
    expect(prisma.submission.update).toHaveBeenCalledWith({
      where: { id: "sub_1" },
      data: { sourceTrackId: "trk_new", artistIdentityId: "ai_1" },
    });
    const snap = prisma.submissionTrackSnapshot.update.mock.calls[0][0];
    expect(snap.data).toMatchObject({ songName: "New Song", artistName: "Nova Lights", artworkS3Key: "art/new.jpg" });
    expect(snap.data).not.toHaveProperty("userProvidedHostNote");
    expect(prisma.submission.update).toHaveBeenCalledWith({ where: { id: "sub_1" }, data: { songChangedAt: expect.any(Date) } });
    expect(events.emit).toHaveBeenCalledWith("ls_1", "queue.songChanged", expect.objectContaining({ entryId: "qe_1" }));
  });

  it("only lets the user who owns the artist change it", async () => {
    await expect(service.swapSong("someone_else", "sub_1", "trk_new")).rejects.toThrow("Only the artist");
    // With no artist attached, the person who sent it owns it
    prisma.submission.findUnique.mockResolvedValue(baseSub({ artistIdentity: null }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).resolves.toMatchObject({ success: true });
  });

  it("won't use a track from someone else's library", async () => {
    prisma.track.findUnique.mockResolvedValue(track({ userId: "other" }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("your own library");
  });

  it("only works while the song is waiting", async () => {
    prisma.submission.findUnique.mockResolvedValue(baseSub({ queueEntry: { id: "qe_1", status: "PLAYING" } }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("playing now");
    prisma.submission.findUnique.mockResolvedValue(baseSub({ queueEntry: { id: "qe_1", status: "MOVED_TO_HISTORY" } }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("waiting in the queue");
  });

  it("applies the host's rules to the new song", async () => {
    prisma.track.findUnique.mockResolvedValue(track({ durationSeconds: 900 }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("up to 10 minutes");
    prisma.track.findUnique.mockResolvedValue(track({ explicitContent: true }));
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("explicit");
    prisma.track.findUnique.mockResolvedValue(track());
    prisma.queueEntry.findFirst.mockResolvedValue({ id: "qe_other" });
    await expect(service.swapSong("u_artist", "sub_1", "trk_new")).rejects.toThrow("already in this host's queue");
  });

  it("changes the artwork to an uploaded picture, or resets it to the track's own", async () => {
    await service.changeArtwork("u_artist", "sub_1", "public-images/submission-artwork/u_artist/x.png");
    expect(images.assertOwnedImage).toHaveBeenCalledWith("u_artist", "submission-artwork", "public-images/submission-artwork/u_artist/x.png");
    expect(prisma.submissionTrackSnapshot.update).toHaveBeenLastCalledWith({
      where: { submissionId: "sub_1" },
      data: { artworkS3Key: "public-images/submission-artwork/u_artist/x.png" },
    });

    prisma.track.findUnique.mockResolvedValue(track({ id: "trk_old", artworks: [{ masterObjectKey: "art/old.jpg" }] }));
    await service.changeArtwork("u_artist", "sub_1", null);
    expect(prisma.submissionTrackSnapshot.update).toHaveBeenLastCalledWith({
      where: { submissionId: "sub_1" },
      data: { artworkS3Key: "art/old.jpg" },
    });
    await expect(service.changeArtwork("intruder", "sub_1", null)).rejects.toThrow("Only the artist");
  });
});

import { cleanHostNote } from "../submissions.service";
describe("Artist's note to the host", () => {
  it("trims, keeps it short, and drops empty notes", () => {
    expect(cleanHostNote("  Listen for the drop at 1:20!  ")).toBe("Listen for the drop at 1:20!");
    expect(cleanHostNote("   ")).toBeNull();
    expect(cleanHostNote(undefined)).toBeNull();
    expect(cleanHostNote("a\n\n\n\n\nb")).toBe("a\n\nb");
    expect(cleanHostNote("x".repeat(400))!.length).toBe(300);
  });
});
