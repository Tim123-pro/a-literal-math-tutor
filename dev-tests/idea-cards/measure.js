// How often the code picks the right "how to find the idea" card. Right = the card that lists one of the problem's topics.
//   node dev-tests/idea-cards/measure.js [--show]
const fs = require("node:fs"), path = require("node:path");
const read = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", p), "utf8"));
const { ideas } = require("../lessons-load.js");
function sets() {
  const topics = read("dev-tests/topic-map/eval-topics.json"), out = {};
  const byId = (l) => new Map(l.map((p) => [p.id, p]));
  const solver = byId(read("dev-tests/solver-eval/problems.json"));
  out["solver eval (hard, English)"] = Object.entries(topics["solver-eval"]).filter(([id]) => solver.has(id)).map(([id, t]) => ({ id, t, q: solver.get(id).problem }));
  const own = JSON.parse(fs.readFileSync(path.join(__dirname, "problems.json"), "utf8"));
  out["own hard problems (Vietnamese and English)"] = own;
  out["holdout (written after the cues)"] = JSON.parse(fs.readFileSync(path.join(__dirname, "holdout.json"), "utf8"));
  return out;
}
function measure(show) {
  const I = ideas(), res = {};
  for (const [name, list] of Object.entries(sets())) {
    const c = { total: 0, right: 0, wrong: 0, none: 0, noCard: 0 };
    list.forEach((p) => {
      const want = p.card ? I.load().filter((x) => p.card.includes(x.id)) : I.load().filter((x) => x.topics.some((t) => p.t.includes(t)));
      if (!want.length) { c.noCard++; return; }
      c.total++;
      const got = I.pick(p.q);
      const r = !got ? "none" : want.includes(got) ? "right" : "wrong";
      c[r]++;
      if (show && r !== "right") console.log(name.slice(0, 6), p.id, "want", want.map((x) => x.id).join("/"), "got", got && got.id, "|", p.q.slice(0, 150));
    });
    res[name] = c;
  }
  return res;
}
module.exports = { measure };
if (require.main === module) console.log(JSON.stringify(measure(process.argv.includes("--show")), null, 1));
