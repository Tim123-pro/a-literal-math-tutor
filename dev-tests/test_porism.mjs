// porism in the app (src/worker/porism-worker.js, porism/porism.wasm, src/js/07b-porism.js), in Node: node dev-tests/test_porism.mjs
//  1. the wasm file is the one vendor/porism/README.md names
//  2. goals of the geometry eval: true ones are proved and every proof passes the checker; false ones never are
//  3. the checker refuses proofs that were tampered with
//  4. what the prompts get: length, names in both languages, and no law of sines for a student who hasn't learnt it
import fs from "fs"; import path from "path"; import crypto from "crypto"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const Porism = new Function(read("src/worker/porism-worker.js") + "\nreturn Porism;")();
const wasm = fs.readFileSync(path.join(root, "porism/porism.wasm"));
let bad = 0;
const ok = (label, cond) => { if (!cond) bad++; console.log((cond ? "PASS " : "FAIL ") + label); };
ok("porism.wasm has the recorded sha256", read("vendor/porism/README.md").includes(crypto.createHash("sha256").update(wasm).digest("hex")));
await Porism.load(wasm);

const tries = [{ use: 2, attempts: 0, seconds: 60 }, { use: 3, attempts: 0, seconds: 60 }, { use: 2, attempts: 256, seconds: 60 }, { use: 3, attempts: 400, seconds: 60 }];
const jobs = JSON.parse(read("dev-tests/fixtures/porism-goals.json")), proofs = [], wrong = [], open = [];
let nTrue = 0, nFalse = 0, ms = 0;
for (const j of jobs) {
  const t = performance.now(), r = Porism.run(Object.assign({}, j, { tries })); ms += performance.now() - t;
  j.goals.forEach((g, i) => {
    const x = r.results[i];
    if (j.true[i]) { nTrue++; if (x.status === "proved") proofs.push({ j, g, x }); else open.push(j.id + " " + x.status); }
    else { nFalse++; if (x.status === "proved") wrong.push(j.id + " " + g); }
  });
}
ok("false statements proved: 0 of " + nFalse + (wrong.length ? " " + wrong : ""), !wrong.length && nFalse >= 12);
ok("true statements proved: " + proofs.length + " of " + nTrue + (open.length ? " (open: " + open.join(", ") + ")" : "") + ", " + Math.round(ms) + " ms", proofs.length >= nTrue - 3);

// tampering: what the checker says to a proof with one thing changed
const clone = (x) => JSON.parse(JSON.stringify(x)), refused = {}, accepted = {};
for (const { j, g, x } of proofs) {
  const facts = j.facts.split(",").map((f) => f.trim()).filter(Boolean), figs = Porism.figuresOf(j, facts), want = Porism.statements(g);
  x.parts.forEach((p, i) => {
    const say = (kind, proof, f, w) => { let good = true; try { Porism.check(proof, p.auxiliary, f || facts, [w || want[i]], figs); } catch (e) { good = false; } const box = good ? accepted : refused; box[kind] = (box[kind] || 0) + 1; };
    say("untouched", p.proof);
    const last = p.proof.steps.findLastIndex((s) => s.rule !== "given");
    if (last >= 0) {
      let q = clone(p.proof); q.steps[last].claim.terms[0][0] *= 3; say("a claim changed", q);
      q = clone(p.proof); q.steps[last].premises = []; say("premises removed", q);
      if (q.steps[last].premises) { q = clone(p.proof); const pr = q.steps[last].premises.find((y) => y.from.length); if (pr) { pr.from[0][1] += pr.from[0][2]; say("a combination changed", q); } }
    }
    const first = p.proof.steps.findIndex((s) => s.rule === "given" && !p.auxiliary.length);
    if (first >= 0) {           // a given the problem doesn't have: drop the facts that state it
      const c = Porism.fromJson(p.proof.steps[first].claim), left = facts.filter((f) => !(Porism.statements(f) || []).some((forms) => forms.some((r) => Porism.same(r, c))));
      if (left.length < facts.length) say("a given the problem lacks", p.proof, left);
    }
    const P = j.points; say("another goal", p.proof, null, Porism.statements("cong " + [P[0], P[1], P[0], P[2]].join(" "))[0]);
  });
}
console.log("   refused " + JSON.stringify(refused) + "  accepted " + JSON.stringify(accepted));
ok("every untouched proof is accepted again", !refused.untouched);
const slips = Object.keys(accepted).filter((k) => k !== "untouched" && k !== "premises removed");
ok("every changed proof is refused" + (slips.length ? ": " + slips : ""), !slips.length);
ok("a step without its premises is refused (" + (accepted["premises removed"] || 0) + " need none)", (accepted["premises removed"] || 0) <= 0.05 * refused["premises removed"]);

// the text for the prompts
const M = new Function("noLimits", read("src/js/07b-porism.js") + "\nreturn { porismText, porismPrompt, porismLevel, PORISM_NAMES, PORISM };")((c) => !String(c.bg || "").trim());
const rules = new Set();
for (const vi of [true, false]) for (const { x } of proofs) for (const p of x.parts) {
  const t = M.porismText(p, vi), s = M.porismPrompt({ porism: { parts: [t] } }).join("\n");
  t.theorems.forEach((r) => rules.add(r));
  if (s.length > 1000 || /undefined|NaN|porism|engine/i.test(s)) ok("text of a proof: " + s.slice(0, 200), false);
}
ok("every theorem used has a name in Vietnamese and English (" + rules.size + ")", [...rules].every((r) => (M.PORISM_NAMES[r] || []).length === 2));
const L = (bg, pure, profileText) => { const l = M.porismLevel({ bg, pure, profileText }); return (l.sines ? "S" : "-") + (l.stewart ? "T" : "-"); };
ok("no background: everything", L("") === "ST");
ok("no background, pure geometry: no law of sines", L("", true) === "-T");
ok("grade 9: no law of sines, no Stewart", L("Lớp 9 (Việt Nam)") === "--" && L("Lớp 9", false, "Grade 9; knows similar triangles, sin and cos of acute angles") === "--");
ok("grade 9 heading for the entrance exam, or the law of sines among the gaps", L("Lớp 9, ôn thi vào lớp 10") === "--" && L("học sinh ôn tuyển sinh lớp 10", false, "Summary: grade 9 student") === "--" &&
  L("Lớp 10", false, "Summary: grade 10\n\nKnows:\n- Vi-ét\n\nNot yet learned / shaky:\n- định lí sin, định lí Stewart") === "--");
ok("grade 10, or the law of sines on the list", L("Lớp 10") === "S-" && L("Lớp 9, đã học định lí sin") === "S-" && L("knows the law of sines and Stewart") === "ST");
console.log(bad ? bad + " FAILED" : "ALL PASS");
process.exit(bad ? 1 : 0);
