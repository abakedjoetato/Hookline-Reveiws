import { describe, expect, it } from "vitest";
import { checkChallenge, makeChallenge } from "../guest-submit.service";

const answerOf = (q: string) => {
  const [a, b] = q.match(/\d+/g)!.map(Number);
  return String(a! + b!);
};

describe("guest human check", () => {
  it("accepts the right sum after a few seconds", () => {
    const now = Date.now();
    const c = makeChallenge(now);
    expect(checkChallenge(c.token, answerOf(c.question), now + 5000)).toBe("ok");
  });

  it("refuses a wrong sum, a forged token, a rushed or a stale answer", () => {
    const now = Date.now();
    const c = makeChallenge(now);
    expect(checkChallenge(c.token, "999", now + 5000)).toBe("wrong");
    expect(checkChallenge(`${c.token}x`, answerOf(c.question), now + 5000)).toBe("wrong");
    expect(checkChallenge("nope", "3", now + 5000)).toBe("wrong");
    expect(checkChallenge(c.token, answerOf(c.question), now + 500)).toBe("too-fast");
    expect(checkChallenge(c.token, answerOf(c.question), now + 16 * 60 * 1000)).toBe("expired");
  });
});
