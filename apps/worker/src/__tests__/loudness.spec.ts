import { describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { measureLoudness, parseLoudnorm } from "../loudness";

const sample = `[Parsed_loudnorm_0 @ 0x1]
{
	"input_i" : "-9.42",
	"input_tp" : "-0.31",
	"input_lra" : "5.10",
	"input_thresh" : "-19.62",
	"output_i" : "-24.01",
	"output_tp" : "-2.00",
	"output_lra" : "4.00",
	"output_thresh" : "-34.20",
	"normalization_type" : "dynamic",
	"target_offset" : "0.01"
}`;

describe("parseLoudnorm", () => {
  it("reads the measured loudness and true peak", () => {
    expect(parseLoudnorm(sample)).toEqual({ lufs: -9.42, truePeakDb: -0.31 });
  });

  it("treats silence and garbage as unmeasured", () => {
    expect(parseLoudnorm(sample.replace('"-9.42"', '"-inf"'))).toBeNull();
    expect(parseLoudnorm("no json here")).toBeNull();
  });
});

let hasFfmpeg = true;
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  hasFfmpeg = false;
}

describe.skipIf(!hasFfmpeg)("measureLoudness with ffmpeg", () => {
  it("measures a loud tone louder than a quiet one", async () => {
    const tone = (volume: string) =>
      execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=440:duration=3,volume=${volume}`, "-f", "wav", "pipe:1"]);
    const loud = await measureLoudness(tone("1.0"));
    const quiet = await measureLoudness(tone("0.1"));
    expect(loud && quiet).toBeTruthy();
    expect(loud!.lufs).toBeGreaterThan(quiet!.lufs + 15);
  });
});
