// Soundness under weaker statements: every problem again with one given taken away (the picture still has it). Whatever is
// then "proved" must hold on figures rebuilt from the remaining givens alone. node drop_given.mjs JOBS.json
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = fs.readFileSync(path.join(root, "src/worker/porism-worker.js"), "utf8").replace("return { load, run,", "return { another, load, run,");
const P = new Function(src + "\nreturn Porism;")(); await P.load(fs.readFileSync(path.join(root, "porism/porism.wasm")));
const c = {};
for (const p of JSON.parse(fs.readFileSync(process.argv[2]))) {
  if (!(p.exact.figures || []).length) continue;
  const facts = p.facts.split(",").map((f) => f.trim()).filter(Boolean), goals = p.goals.filter((g, i) => p.expect[i] === "true");
  facts.forEach((f, k) => {
    const left = facts.filter((_, i) => i !== k), r = P.run({ points: p.points, facts: left.join(","), goals, figures: p.exact.figures, tries: [{ use: 3, attempts: 64, seconds: 2 }] });
    goals.forEach((g, i) => {
      let v = r.results[i].status;
      if (v === "proved") {
        const at = P.figuresOf({ points: p.points, figures: p.exact.figures }, left)[0]; let n = 0, moved = 0, no = 0;
        for (let t = 0; t < 12 && n < 4; t++) { const q = P.another(at, left, 0.003); if (!q) continue; n++; const off = (x) => Math.max(...P.statements(x).map((s) => Math.min(...s.map((y) => Math.abs(P.measure(y, q)[0]))))); if (off(f) > 1e-20) moved++; if (off(g) > 1e-20) no++; }
        v = !n ? "proved, no figure" : no ? "proved, FALSE" : moved ? "proved, holds without the given" : "proved, the given follows from the others";
        if (no) console.log(p.id, g, "without", f);
      }
      c[v] = (c[v] || 0) + 1;
    });
  });
}
console.log(c);
