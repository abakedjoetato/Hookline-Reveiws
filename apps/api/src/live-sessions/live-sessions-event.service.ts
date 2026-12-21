import { Injectable } from "@nestjs/common";
import { Subject } from "rxjs";

export interface LiveSessionEvent {
  sessionId: string;
  type: string;
  payload?: any;
}

/** Why a live's queue changed, for "queue.changed" messages */
export type QueueChangeReason =
  | "submitted"
  | "paid"
  | "boosted"
  | "refunded"
  | "payment-failed"
  | "reported"
  | "artwork-ready"
  | "ai-flag"
  | "sound-check"
  | "song-ready"
  | "passed-in"
  | "passed-out";

@Injectable()
export class LiveSessionsEventService {
  private eventsSubject = new Subject<LiveSessionEvent>();

  public events$ = this.eventsSubject.asObservable();

  emit(sessionId: string, type: string, payload?: any) {
    this.eventsSubject.next({ sessionId, type, payload });
  }

  /**
   * Tells everyone watching a live (the host's panel, the station page) that
   * its queue changed, so new songs, payments and boosts show at once instead
   * of on the next timed refresh. Carries no queue data; pages fetch it.
   */
  queueChanged(sessionId: string | null | undefined, reason: QueueChangeReason, entryId?: string | null) {
    if (!sessionId) return;
    this.emit(sessionId, "queue.changed", { reason, ...(entryId ? { entryId } : {}), at: new Date().toISOString() });
  }
}
