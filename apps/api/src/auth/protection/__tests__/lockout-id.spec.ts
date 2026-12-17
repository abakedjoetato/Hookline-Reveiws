import { describe, it, expect } from "vitest";
import { lockoutId } from "../auth-protection.service";

describe("Failed sign-ins are counted per account, whatever the letter case", () => {
  it("gives every spelling of the same email or username one key", () => {
    expect(lockoutId("Sam@Example.com")).toBe("sam@example.com");
    expect(lockoutId("  SAM@example.COM ")).toBe("sam@example.com");
    expect(lockoutId("DJ_Sam")).toBe("dj_sam");
  });
});
