// The app's porism worker code on prepared jobs (see README.md): node eval_app.mjs JOBS.json OUT.json [attempts] [use]
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const Porism = new Function(fs.readFileSync(path.join(root, "src/worker/porism-worker.js"), "utf8") + "\nreturn Porism;")();
await Porism.load(fs.readFileSync(path.join(root, "porism/porism.wasm")));
const [, , inp, out, attempts = "4000", use = "app"] = process.argv;
const rows = [], count = {};
for (const p of JSON.parse(fs.readFileSync(inp))) {
  const t = performance.now();
  const goals = p.goals.map((g, i) => { const x = (p.exact.results || [])[i] || {}; return /^acompute/.test(g) && x.value_deg ? g.replace("acompute", "aconst") + " " + x.value_deg : g; });
  const r = Porism.run({ points: p.points, facts: p.facts, goals, figures: p.exact.figures, coords: p.coords, tries: use === "app" ? [{ use: 2, attempts: 0, seconds: 1 }, { use: 3, attempts: 0, seconds: 1 }, { use: 2, attempts: 256, seconds: 0.8 }, { use: 3, attempts: 4000, seconds: 2.5 }] : use.split("+").map((u) => ({ attempts: +attempts, seconds: 8, use: +u })) });
  const ms = performance.now() - t;
  p.goals.forEach((g, i) => { const x = r.results[i], e = p.expect[i], k = e + " " + x.status; count[k] = (count[k] || 0) + 1; rows.push({ id: p.id, goal: g, expect: e, level: p.level, exact: ((p.exact.results || [])[i] || {}).status, ...x, ms: Math.round(ms) }); if (x.status !== "proved" && e !== "trap" || (e === "trap" || e === "false") && x.status === "proved" || x.error) console.log(p.id, e, x.status, x.why || "", x.error || "", g, Math.round(ms) + "ms"); });
}
const q = (f) => { const a = rows.map(f).filter((x) => x != null).sort((x, y) => x - y); return "median " + a[a.length >> 1].toFixed(3) + " p90 " + a[Math.floor(a.length * .9)].toFixed(3) + " max " + a.at(-1).toFixed(2) + " sum " + a.reduce((x, y) => x + y, 0).toFixed(1); };
console.log(count); console.log("prover s:", q((r) => r.seconds)); console.log("check s:", q((r) => r.check_seconds));
fs.writeFileSync(out, JSON.stringify(rows));
