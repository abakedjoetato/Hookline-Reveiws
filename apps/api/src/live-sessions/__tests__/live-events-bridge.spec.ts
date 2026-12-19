import { describe, expect, it } from "vitest";
import { LiveSessionsEventService } from "../live-sessions-event.service";
import { LiveEventsBridge } from "../live-events-bridge";

describe("LiveEventsBridge", () => {
  it("passes the worker's messages on as queue.changed", () => {
    const events = new LiveSessionsEventService();
    const seen: any[] = [];
    events.events$.subscribe((e) => seen.push(e));
    const bridge = new LiveEventsBridge(events);
    bridge.handle(JSON.stringify({ sessionId: "s1", reason: "artwork-ready", entryId: "e1" }));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ sessionId: "s1", type: "queue.changed", payload: { reason: "artwork-ready", entryId: "e1" } });
  });

  it("ignores anything else on the channel", () => {
    const events = new LiveSessionsEventService();
    const seen: any[] = [];
    events.events$.subscribe((e) => seen.push(e));
    const bridge = new LiveEventsBridge(events);
    bridge.handle("not json");
    bridge.handle(JSON.stringify({ sessionId: "s1", reason: "session.ended" }));
    bridge.handle(JSON.stringify({ reason: "ai-flag" }));
    expect(seen).toHaveLength(0);
  });
});
