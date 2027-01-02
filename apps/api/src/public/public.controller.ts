import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { PublicService } from "./public.service";
import { SiteCustomizationService } from "./site-customization.service";
import { ImagesService } from "../storage/images.service";
import type { StorageService } from "../storage/storage.interface";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { artKeyFromToken } from "../common/art-link";

/**
 * Unauthenticated endpoints (no SessionGuard): /api/v1/theme/public,
 * /stations, /stations/:hostname, /overlay/:hostname, /profile/:username
 * and /media/public/* for uploaded branding images.
 */
@Controller()
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly customization: SiteCustomizationService,
    private readonly images: ImagesService,
  ) {}

  @Get("theme/public")
  getTheme() {
    return this.customization.getPublic();
  }

  @Get("stations")
  listStations() {
    return this.publicService.listStations();
  }

  @Get("stations/:hostname")
  getStation(@Param("hostname") hostname: string) {
    return this.publicService.getStation(hostname);
  }

  /** Site-wide weekly Top 3 (most-played songs across every host). */
  @Get("weekly-top3")
  getWeeklyTop3(@Query("date") date?: string) {
    return this.publicService.getWeeklyTop3(date);
  }

  /** Kept for older links: the Top 3 is site-wide, so this is the same chart. */
  @Get("stations/:hostname/weekly-top3")
  getStationWeeklyTop3(@Query("date") date?: string) {
    return this.publicService.getWeeklyTop3(date);
  }

  /** A skip sale the host is running (null when there isn't one) */
  @Get("stations/:hostname/skip-sale")
  getSkipSale(@Param("hostname") hostname: string) {
    return this.publicService.getSkipSale(hostname);
  }

  /** Songs the host already played in this live, or in the last one while offline */
  @Get("stations/:hostname/played")
  getPlayed(@Param("hostname") hostname: string) {
    return this.publicService.getPlayed(hostname);
  }

  @Get("stations/:hostname/top-supporters")
  getTopSupporters(@Param("hostname") hostname: string) {
    return this.publicService.getTopSupporters(hostname);
  }

  @Get("overlay/:hostname")
  getOverlay(@Param("hostname") hostname: string) {
    return this.publicService.getOverlay(hostname);
  }

  /** Alerts overlay: tips and priority purchases since ?since= (the last poll's "now") */
  @Get("overlay/:hostname/alerts")
  getOverlayAlerts(@Param("hostname") hostname: string, @Query("since") since?: string) {
    return this.publicService.getOverlayAlerts(hostname, since);
  }

  /** Up next overlay: the next ?count= songs (1-5, default 3) */
  @Get("overlay/:hostname/up-next")
  getOverlayUpNext(@Param("hostname") hostname: string, @Query("count") count?: string) {
    const n = Number.parseInt(count ?? "3", 10);
    return this.publicService.getOverlayUpNext(hostname, Number.isFinite(n) ? n : 3);
  }

  /**
   * The artwork of a song the overlay shows (playing, or waiting in this live);
   * 404 once it's gone. Sent directly, never as an expiring storage link, so a
   * browser source left open for hours keeps working. Short cache: an artist
   * can change their song's artwork while it waits.
   */
  @Get("overlay/:hostname/artwork/:entryId")
  async getOverlayArtwork(
    @Param("hostname") hostname: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
    @Res() res: Response,
  ) {
    const key = await this.publicService.overlayArtworkKey(hostname, entryId);
    if (!key) throw new NotFoundException("No artwork");
    await sendStoredFile(res, this.publicService.store, key, "public, max-age=60");
  }

  /**
   * A song's artwork by its lasting address (see common/art-link). The token
   * names one stored file, which never changes, so browsers keep it for good
   * and the host's queue and player never reload or lose it.
   */
  @Get("media/art/:token")
  async getSongArt(@Param("token") token: string, @Res() res: Response) {
    const key = artKeyFromToken(token);
    if (!key) throw new NotFoundException("Artwork not found");
    await sendStoredFile(res, this.publicService.store, key, FOREVER);
  }

  /** Top-bar people search (?q=), up to 8 matches */
  @Get("people/search")
  searchPeople(@Query("q") q?: string) {
    return this.publicService.searchPeople(q ?? "");
  }

  @Get("profile/:username")
  getProfile(@Param("username") username: string) {
    return this.publicService.getProfile(username);
  }

  /** Signed upload URL for a profile picture, artist picture or station image. */
  @Post("media/images/upload-url")
  @UseGuards(SessionGuard)
  createImageUploadUrl(
    @Req() req: RequestWithUser,
    @Body() body: { purpose?: string; mimeType?: string; fileSize?: number },
  ) {
    return this.images.createUploadUrl(req.user.id, body ?? {});
  }

  /**
   * An uploaded profile, artist, station or badge picture. Sent directly (not
   * as an expiring storage link, which broke pictures on pages left open over
   * an hour). Every upload has its own name, so it can be kept for good.
   */
  @Get("media/image/*")
  async getPublicImage(@Req() req: Request, @Res() res: Response) {
    const key = this.images.publicImageKey(String((req.params as Record<string, string>)[0] ?? ""));
    if (!key) throw new NotFoundException("Image not found");
    await sendStoredFile(res, this.images.store, key, FOREVER);
  }

  /** An uploaded logo, favicon or default artwork, sent directly (see above) */
  @Get("media/public/*")
  async getPublicMedia(@Req() req: Request, @Res() res: Response) {
    const key = this.customization.publicAssetKey(String((req.params as Record<string, string>)[0] ?? ""));
    if (!key) throw new NotFoundException("Asset not found");
    await sendStoredFile(res, this.images.store, key, FOREVER);
  }
}

/** Uploaded files never change under the same name (each upload gets a new one) */
const FOREVER = "public, max-age=31536000, immutable";

/**
 * Sends a stored file to the browser. Falls back to a short-lived redirect
 * (not cached) if this storage can't be read directly.
 */
async function sendStoredFile(res: Response, store: StorageService, key: string, cacheControl: string) {
  if (!store.getObject) {
    if (!(await store.verifyObjectExists(key))) throw new NotFoundException("Not found");
    res.setHeader("Cache-Control", "no-store");
    return res.redirect(302, await store.createPresignedDownload(key, 60 * 60));
  }
  const file = await store.getObject(key);
  if (!file) throw new NotFoundException("Not found");
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const byExt: Record<string, string> = { gif: "image/gif", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon" };
  const type = file.contentType.startsWith("image/") ? file.contentType : byExt[ext] ?? file.contentType;
  res.setHeader("Content-Type", type);
  if (file.contentLength) res.setHeader("Content-Length", String(file.contentLength));
  if (file.eTag) res.setHeader("ETag", file.eTag);
  res.setHeader("Cache-Control", cacheControl);
  // Pictures may be shown by other sites' pages too (e.g. an OBS browser source)
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  if (type === "image/svg+xml") res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
  await new Promise<void>((resolve, reject) => {
    file.body.on("error", reject);
    res.on("finish", resolve);
    res.on("close", resolve);
    file.body.pipe(res);
  });
}
