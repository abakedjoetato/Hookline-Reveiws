import { describe, it, expect } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { UuidParamsPipe, isIdParamName } from "../uuid-params.pipe";

const pipe = new UuidParamsPipe();
const ID = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("Malformed ids in the URL are a 400, not a server error", () => {
  it("passes real ids through", () => {
    expect(pipe.transform(ID, { type: "param", data: "id" })).toBe(ID);
    expect(pipe.transform(ID, { type: "param", data: "entryId" })).toBe(ID);
  });

  it("rejects ids that aren't UUIDs", () => {
    expect(() => pipe.transform("abc", { type: "param", data: "id" })).toThrow(BadRequestException);
    expect(() => pipe.transform("ls_1", { type: "param", data: "tipId" })).toThrow(BadRequestException);
  });

  it("leaves other params, bodies and queries alone", () => {
    expect(pipe.transform("dj-sam", { type: "param", data: "hostname" })).toBe("dj-sam");
    expect(pipe.transform("weekly-top-3", { type: "param", data: "badgeKey" })).toBe("weekly-top-3");
    expect(pipe.transform("abc", { type: "query", data: "id" })).toBe("abc");
    const body = { id: "abc" };
    expect(pipe.transform(body, { type: "body" })).toBe(body);
  });

  it("knows which params are ids", () => {
    expect(["id", "userId", "liveSessionId", "submissionId"].every(isIdParamName)).toBe(true);
    expect(["hostname", "slug", "username", "badgeKey", "identity"].some(isIdParamName)).toBe(false);
  });
});
