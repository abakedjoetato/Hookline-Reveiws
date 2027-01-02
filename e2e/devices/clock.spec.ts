import { test } from "@playwright/test";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
test("bare audio clock", async ({ page }, info) => {
  execFileSync("ffmpeg", ["-loglevel","error","-y","-f","lavfi","-i","aevalsrc='0.3*sin(2*PI*(500*t+15*t*t))':s=44100:d=100","-ac","2","-b:a","192k","/tmp/c.mp3"]);
  const b64 = readFileSync("/tmp/c.mp3").toString("base64");
  await page.goto("/login");
  await page.evaluate((b) => { (window as any).__b = b; }, b64);
  await page.mouse.click(5, 5);
  const out = await page.evaluate(async () => {
    const bytes = Uint8Array.from(atob((window as any).__b), (c) => c.charCodeAt(0));
    const audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" })));
    document.body.append(audio);
    await new Promise((r) => { audio.oncanplay = r; audio.load(); });
    const ctx = new AudioContext(); const ear = ctx.createAnalyser(); ear.fftSize = 16384; ear.smoothingTimeConstant = 0;
    await audio.play();
    ctx.createMediaElementSource(audio).connect(ear); ear.connect(ctx.destination); await ctx.resume();
    await new Promise((r) => setTimeout(r, 1500));
    const rows: unknown[] = [];
    for (const to of [70, 33, 88, 20]) {
      audio.currentTime = to;
      for (const wait of [900, 1500]) {
        await new Promise((r) => setTimeout(r, wait));
        const bins = new Float32Array(ear.frequencyBinCount); ear.getFloatFrequencyData(bins);
        const shown = audio.currentTime; const hz = ctx.sampleRate / ear.fftSize;
        let best = Math.round(400 / hz); for (let i = best; i * hz < 4000; i++) if (bins[i] > bins[best]) best = i;
        rows.push({ to, wait, shown: +shown.toFixed(2), heard: +((best * hz - 500) / 30 + ear.fftSize / ctx.sampleRate / 2).toFixed(2), level: Math.round(bins[best]) });
      }
    }
    return rows;
  });
  console.log("[clock] " + info.project.name + " " + JSON.stringify(out));
});
