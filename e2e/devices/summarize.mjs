// Turns the audit's findings.jsonl into a short readable list for the CI summary
import { existsSync, readFileSync } from "node:fs";

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.log("No findings file (the audit didn't run).");
  process.exit(0);
}
const rows = readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const out = ["## Device audit", ""];
for (const r of rows) {
  const problems = [];
  if (r.status >= 400 && !/404/.test(r.url)) problems.push(`status ${r.status}`);
  if (r.overflowPx > 1) problems.push(`scrolls sideways ${r.overflowPx}px: ${r.overflowing?.slice(0, 2).join(" | ")}`);
  if (r.smallInputs?.length) problems.push(`iPhone-zoom inputs: ${r.smallInputs.length}`);
  if (r.smallTargets?.length) problems.push(`small tap targets: ${r.smallTargets.length} e.g. ${r.smallTargets.slice(0, 2).join(" | ")}`);
  if (r.covered?.length) problems.push(`hidden under bar: ${r.covered.join(" | ")}`);
  if (r.brokenImages?.length) problems.push(`broken images: ${r.brokenImages.join(", ")}`);
  if (r.errors?.length) problems.push(`errors: ${r.errors.slice(0, 3).join(" | ")}`);
  if (r.dialog && r.dialog.open && (!r.dialog.fitsWidth || !r.dialog.lastReachable)) problems.push(`dialog: ${JSON.stringify(r.dialog)}`);
  if (r.problem) problems.push(r.problem);
  if (r.flow && !problems.length) problems.push(`ok ${JSON.stringify({ ...r, project: undefined, flow: undefined })}`.slice(0, 300));
  if (problems.length) out.push(`- **${r.project}** ${r.role ?? ""} ${r.url ?? r.flow}: ${problems.join("; ")}`);
}
// Upload results as a table: one row per file or link, one column per device
const uploads = rows.filter((r) => r.upload);
if (uploads.length) {
  const projects = [...new Set(uploads.map((r) => r.project))];
  const cases = [...new Set(uploads.map((r) => r.upload))];
  out.push("", "## Uploads and links", "", `| What | Expected | ${projects.join(" | ")} |`, `|---|---|${projects.map(() => "---").join("|")}|`);
  for (const c of cases) {
    const mine = uploads.filter((r) => r.upload === c);
    const cell = (p) => {
      const r = mine.find((m) => m.project === p);
      if (!r) return "–";
      return r.problem ? `**${r.outcome}**` : r.outcome;
    };
    out.push(`| ${c.replace(/\|/g, "/")} | ${mine[0].expected} | ${projects.map(cell).join(" | ")} |`);
  }
}
console.log(out.join("\n"));
