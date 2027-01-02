// Lessons with fading help and the idea cards (T4), without the page.   node dev-tests/test_lesson_fade.js
const assert = require("node:assert/strict");
const { load } = require("./lessons-load.js");
const { Lessons: L, IdeaCards: I } = load();
let n = 0;
const t = (name, f) => { f(); n++; console.log("ok   " + name); };
const steps = (s) => { let a = 0; return L.stepEnds(s).map((b) => { const x = s.slice(a, b).trim(); a = b; return x; }); };

t("steps: one per line; a formula line stays with the line before, a title with what follows", () => {
  assert.deepEqual(steps("Step one.\nStep two.\n\nStep three."), ["Step one.", "Step two.", "Step three."]);
  assert.deepEqual(steps("We get:\n$$x = 1\n + 2$$\nSo $x=3$."), ["We get:\n$$x = 1\n + 2$$", "So $x=3$."]);
  assert.deepEqual(steps("**Bước 1:**\nA.\n**Bước 2:**\nB."), ["**Bước 1:**\nA.", "**Bước 2:**\nB."]);
  assert.deepEqual(steps("Ta có\n$$a$$\n$$b$$\nVậy c."), ["Ta có\n$$a$$\n$$b$$", "Vậy c."]);
});
t("steps: one line is cut into sentences, never inside maths, decimals or '1.'", () => {
  assert.deepEqual(steps("Ta có $a. B = 1$. Do đó $x = 2.5$. Vậy xong."), ["Ta có $a. B = 1$.", "Do đó $x = 2.5$.", "Vậy xong."]);
  assert.deepEqual(steps("1. Do this, then that"), ["1. Do this, then that"]);
  assert.deepEqual(steps(""), []);
});
t("the pieces always join back to the full solution", () => {
  for (const s of ["A.\n\n$$x$$\nB: \n- c\n- d\n", "```figure\nA.\nB\n```\nThen. Done.", "\n\nX. Y."]) {
    const e = L.stepEnds(s); assert.equal(s.slice(0, e[e.length - 1]).trimEnd(), s.trimEnd(), JSON.stringify(s));
  }
});
const ls = (exs, fade) => ({ examples: exs, fade });
const ex = (solution, answer) => ({ q: "q", solution, answer });
t("stages: full, last third hidden, alone", () => {
  const six = "A.\nB.\nC.\nD.\nE.\nSo $x = 7$.";
  const l = ls([ex(six, "7"), ex(six, "7"), ex(six, "7")]);
  assert.deepEqual([0, 1, 2].map((i) => { const s = L.stageOf(l, i); return [s.kind, s.shown]; }), [["full", 6], ["fade", 4], ["alone", 0]]);
  l.fade = { 1: { shown: 5 }, 2: { shown: 99 } };
  assert.deepEqual([1, 2].map((i) => L.stageOf(l, i).shown), [5, 6]);
});
t("the shown part never states the final answer", () => {
  assert.deepEqual([L.stageOf(ls([ex("A", 1), ex("Set $t$.\nThus $x^2+y^2 \\ge 8$.\nEquality at $x=y=2$.", "$8$")]), 1)].map((s) => [s.kind, s.shown]), [["fade", 1]]);
  assert.equal(L.stageOf(ls([ex("A", 1), ex("So min is $x = \\dfrac12$.\nCheck.\nDone.", "x = \\frac{1}{2}")]), 1).kind, "alone");
  assert.equal(L._tells("$x = 12$ and $y = 2x$", "2"), false);
  assert.equal(L._tells("So $x = 2$ or $x = 3$", "x = 2; x = 3"), true);
  assert.equal(L._tells("$x = 2$", "x = 2; x = 3"), false);
  assert.equal(L._tells("anything", "proof"), false);
});
t("odd lessons: no solution, one example, unusual answers", () => {
  assert.equal(L.stageOf(ls([ex("", "")]), 0).kind, "full");
  assert.equal(L.stageOf(ls([ex("A", 1), { q: "q" }]), 1).kind, "full");
  assert.equal(L.stageOf(ls([ex("A", 1), ex("Just one sentence", null)]), 1).kind, "alone");
});
const eq = { kind: "equation", vars: ["x"] }, mn = { kind: "extremum", vars: ["x", "y"] }, sy = { kind: "system", vars: ["x", "y"] };
const cmp = (answer, text, engine, q) => L.compareAnswer({ q: q || "Find the minimum of $x^2 + y^2$.", answer, engine }, text);
t("answers: right", () => {
  for (const [a, b, e] of [["2", "x = 2", eq], ["$x = 2$", "2", eq], ["x = 2; x = -3", "-3, 2", eq], ["$x=2$ hoặc $x=3$", "x=3 và x=2", eq], ["\\frac{1}{2}", "0,5", eq], ["1/2", "$\\dfrac{1}{2}$", eq],
    ["8", "x^2+y^2 = 8", mn], ["8", "The minimum is 8.", mn], ["8", "min = 8", mn], ["2\\sqrt{3}", "2√3", mn], ["x = 1, y = 2", "y = 2; x = 1", sy], ["x_1 = 1, x_2 = 4", "4; 1", eq], ["±2", "2; -2", eq], ["2; 3", "2,3", eq]])
    assert.equal(cmp(a, b, e), "right", a + " | " + b);
});
t("answers: never 'right' when they are not", () => {
  for (const [a, b, e] of [["2", "12", eq], ["2", "-2", eq], ["2", "x ≠ 2", eq], ["2", "x = 2 or x = 3", eq], ["2; 3", "2", eq], ["8", "x = 8", mn], ["8", "x ≥ 8", mn], ["8", "not 8", mn], ["8", "không phải 8", mn], ["x = 1, y = 2", "x = 2, y = 1", sy], ["x = 1, y = 2", "1, 2", sy],
    ["(1; 2)", "1; 2", sy], ["x > 2", "2", eq], ["proof", "proof", null], ["8", "a long text that ends in 8 but says something else = 3", mn], ["8", "", mn], [undefined, "8", mn], ["8", "2x = 8", eq], ["1/2", "2", eq], ["8", "x^2 = 8", mn]])
    assert.notEqual(cmp(a, b, e), "right", a + " | " + b);
  assert.equal(cmp("2", "3", eq), "differs");
  assert.equal(cmp("x > 2", "x > 2", eq), "unread");
});
t("downloads keep every full solution, whatever is still hidden on the page", () => {
  const l = { method: "M", lang: "Vietnamese", examples: [ex("ONE.\nTWO.", "1"), ex("THREE.\nFOUR.\nFIVE.", "5"), ex("SIX.\nSEVEN.", "7")], fade: {} };
  const md = L.toMarkdown(l);
  for (const e of l.examples) assert.ok(md.includes(e.solution));
});
t("cards: complete in both languages, known topics, balanced maths", () => {
  const ids = new Set(JSON.parse(require("node:fs").readFileSync(__dirname + "/../src/data/topic-map.json", "utf8")).map((x) => x.id));
  const seen = new Set();
  I.load().forEach((c) => {
    assert.ok(!seen.has(c.id)); seen.add(c.id);
    c.topics.forEach((x) => assert.ok(ids.has(x), x));
    for (const g of ["vi", "en"]) {
      assert.ok(c[g].name && c[g].first.length >= 3 && c[g].change.length >= 2, c.id);
      assert.deepEqual([c.vi.first.length, c.vi.change.length], [c.en.first.length, c.en.change.length], c.id);
      c[g].first.concat(c[g].change).forEach((s) => assert.equal(s.split("$").length % 2, 1, s));
    }
  });
});
t("cards: picked for a problem; the last question counts in geometry; nothing for an empty text", () => {
  assert.equal(I.pick(""), null); assert.equal(I.pick(null), null);
  assert.equal(I.pick("Cho số dương $x$. Chứng minh $x + 1/x \\ge 2$").id, "ineq");
  const { measure } = require("./idea-cards/measure.js");
  const m = measure(false);
  Object.entries(m).forEach(([k, c]) => { console.log("     " + k + ": " + c.right + " right, " + c.wrong + " other kind, " + c.none + " none, of " + c.total); assert.ok(c.right / c.total >= 0.75 && c.wrong / c.total <= 0.1, k); });
});
console.log(n + " groups passed");
