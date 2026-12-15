import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { PublicService } from "./public.service";
import { SiteCustomizationService } from "./site-customization.service";
import { ImagesService } from "../storage/images.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";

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

  /** The playing song's artwork for the overlay (404 once it stops playing). */
  @Get("overlay/:hostname/artwork/:entryId")
  async getOverlayArtwork(
    @Param("hostname") hostname: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
    @Res() res: Response,
  ) {
    const url = await this.publicService.resolveOverlayArtwork(hostname, entryId);
    if (!url) throw new NotFoundException("No artwork");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.redirect(302, url);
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

  /** Redirects to a short-lived link for an uploaded profile/artist/station picture. */
  @Get("media/image/*")
  async getPublicImage(@Req() req: Request, @Res() res: Response) {
    const objectKey = String((req.params as Record<string, string>)[0] ?? "");
    const url = await this.images.resolvePublic(objectKey);
    if (!url) throw new NotFoundException("Image not found");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.redirect(302, url);
  }

  /** Redirects to a short-lived storage link for an uploaded logo, favicon or artwork. */
  @Get("media/public/*")
  async getPublicMedia(@Req() req: Request, @Res() res: Response) {
    const objectKey = String((req.params as Record<string, string>)[0] ?? "");
    const url = await this.customization.resolvePublicAsset(objectKey);
    if (!url) throw new NotFoundException("Asset not found");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.redirect(302, url);
  }
}
