import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { CollabSplitInput } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { CollabService } from "./collab.service";

const UUID = /^[0-9a-f-]{36}$/i;

/** Reads the split from a request, keeping only the fields we use */
function splitFrom(body: unknown): CollabSplitInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const guests = Array.isArray(b.guests) ? b.guests : [];
  const split: CollabSplitInput = {
    leadPercent: Number(b.leadPercent),
    guests: guests.map((g) => ({
      stationId: String((g as Record<string, unknown>)?.stationId ?? ""),
      sharePercent: Number((g as Record<string, unknown>)?.sharePercent),
    })),
  };
  if (split.guests.some((g) => !UUID.test(g.stationId))) throw new BadRequestException("Pick the hosts to collab with.");
  return split;
}

/** Collab lives: share one queue with other hosts and split its money */
@Controller("host/collab")
@UseGuards(SessionGuard)
export class CollabController {
  constructor(private readonly collabs: CollabService) {}

  @Get()
  state(@Req() req: RequestWithUser) {
    return this.collabs.state(req.user.id);
  }

  /** Hosts you could invite, by station name or address */
  @Get("targets")
  targets(@Req() req: RequestWithUser, @Query("q") q?: string) {
    return this.collabs.targets(req.user.id, q ?? "");
  }

  @Post()
  create(@Req() req: RequestWithUser, @Body() body: unknown) {
    return this.collabs.create(req.user.id, splitFrom(body));
  }

  @Put(":id/split")
  updateSplit(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.collabs.updateSplit(req.user.id, id, splitFrom(body));
  }

  @Post(":id/accept")
  accept(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.collabs.accept(req.user.id, id);
  }

  @Post(":id/decline")
  decline(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.collabs.decline(req.user.id, id);
  }

  @Post(":id/leave")
  leave(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.collabs.leave(req.user.id, id);
  }

  @Post(":id/end")
  end(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.collabs.end(req.user.id, id);
  }
}
