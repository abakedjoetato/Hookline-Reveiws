import { describe, expect, it } from "vitest";
import { cleanCredits } from "../song-credits";

describe("cleanCredits", () => {
  it("trims names, drops blanks and repeats", () => {
    expect(
      cleanCredits([
        { name: "  Ana  Ray ", role: "PRODUCER" },
        { name: "", role: "WRITER" },
        { name: "ana ray", role: "PRODUCER" },
        { name: "Ana Ray", role: "WRITER" },
      ]),
    ).toEqual([
      { name: "Ana Ray", role: "PRODUCER" },
      { name: "Ana Ray", role: "WRITER" },
    ]);
  });

  it("refuses unknown roles, long names and long lists", () => {
    expect(() => cleanCredits([{ name: "Bo", role: "DJ" }])).toThrow(/role/);
    expect(() => cleanCredits([{ name: "x".repeat(81), role: "OTHER" }])).toThrow(/80/);
    expect(() => cleanCredits(Array.from({ length: 13 }, (_, i) => ({ name: `N${i}`, role: "OTHER" })))).toThrow(/12/);
    expect(() => cleanCredits("nope")).toThrow(/list/);
  });
});
