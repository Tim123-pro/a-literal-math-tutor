// The app's own reader on a problem file: node read.js problems.json OUT.json  → {id: {parts} | null}
const fs = require("fs"), path = require("path");
const S = (f) => fs.readFileSync(path.join(__dirname, "../../src/js", f), "utf8");
const {readRoutine: read, routineIntake} = new Function("window", "el", "fastUntil", "ALG", "isVi", S("03b-engine-scout.js") + S("03c-routine.js").split("  // ---------- the run ----------")[0] + "\n;return {readRoutine, routineIntake};"  )({}, {}, null, null, () => true);
const P = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), "utf8")), out = {};
for (const p of P) { const t = routineIntake(p.text); out[p.id] = t && read(t); }   // as in the page: text typed without $ too;
fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
