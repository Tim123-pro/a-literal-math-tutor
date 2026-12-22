// The comparison behind the double reading of handwriting (src/js/12a-reader.js). Run from the repo root:  node dev-tests/test_reader.js
const fs = require("node:fs"), vm = require("node:vm");
const ctx = { console, setTimeout };
const tag = (t, n) => { const m = String(t || "").match(new RegExp("<" + n + ">([\\s\\S]*?)</" + n + ">", "i")); return m ? m[1] : null; };
ctx.tag = tag; ctx.isPermanent = () => false;
ctx.createImageBitmap = async () => { throw new Error("no images here"); };       // pageHalves then hands back the page itself
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("src/js/12a-reader.js", "utf8") + "\nObject.assign(globalThis, { readKey, readDiff, parseReadings, parsePages, readTwice, rereadLines, readLines });", ctx);
let fails = 0;
const ok = (name, cond, detail) => { console.log((cond ? "ok   " : "FAIL ") + name + (cond ? "" : " — " + JSON.stringify(detail))); if (!cond) fails++; };
const same = (a, b) => ctx.readKey(a) === ctx.readKey(b);

for (const [a, b] of [["$x^{2}-5x+6=0$", "$x^2 - 5x + 6 = 0.$"], ["$\\dfrac{1}{2}$", "$\\frac12$"], ["$x \\leq 3$", "x ≤ 3"], ["$\\left(x+1\\right)$", "$(x+1)$"], ["Vậy tổng bằng 5", "Vây tông băng 5"], ["$\\Rightarrow x = 2$", "⇒ $x=2$"], ["$\\Delta = 1$", "Δ = 1"]])
  ok("same line: " + a + "  |  " + b, same(a, b), [ctx.readKey(a), ctx.readKey(b)]);
for (const [a, b] of [["$x = 1$", "$x = 7$"], ["$x = -3$", "$x = 3$"], ["$x < 3$", "$x \\le 3$"], ["$x^2$", "$x2$"], ["$\\sqrt{x+1}$", "$\\sqrt{x}+1$"], ["$\\frac{a+b}{2}$", "$a+\\frac{b}{2}$"], ["$1,5$", "$15$"], ["$x_1$", "$x_2$"], ["$AB = CD$", "$AB = CO$"]])
  ok("different: " + a + "  |  " + b, !same(a, b), ctx.readKey(a));

const D = (a, b) => ctx.readDiff(a, b);
ok("no dispute between equal copies", D(["a) $x=1$", "$y=2$"], ["a) $x = 1$", "$y = 2$."]).length === 0);
let d = D(["$x=1$", "$y=7$", "$z=3$"], ["$x=1$", "$y=1$", "$z=3$"]);
ok("only the line that differs is disputed", d.length === 1 && d[0].at === 1 && d[0].b === "$y=1$", d);
ok("a line one copy missed is disputed", D(["$x=1$", "$z=3$"], ["$x=1$", "$y=2$", "$z=3$"]).length === 1);
const r = ctx.parseReadings('<r n="1" sure="yes">$x=1$</r>\n<r n="2" sure="no">$y$</r><r n=3></r>');
ok("answers are read with their certainty", r.get(1).sure && !r.get(2).sure && r.get(3).text === "", [...r]);
ok("page blocks", ctx.parsePages('<page n="1">a\nb</page><page n="3">c</page>').get(3)[0] === "c");

(async () => {
  const pages = ["$x=8$\nA", "$y=2$\nB"], seen = [];
  const block = (list) => list.map((t, i) => '<page n="' + (i + 1) + '">' + t + "</page>").join("");
  const run = (second, settle) => ctx.readTwice(["p1", "p2"], "work", "ctx", async (p, imgs) => {
    seen.push(p); if (/Two people copied/.test(p)) return settle; if (/^The images are pages of/.test(p)) { if (second instanceof Error) throw second; return block(second); } return block(pages);
  });
  let out = await run(["$x=3$\nA", "$y=2$\nB"], '<r n="1" sure="yes">$x=3$</r>');
  ok("settled for one page, the other untouched", out[0].text === "$x=3$\nA" && out[1].text === pages[1] && out[0].changed.length === 1 && seen.length === 3, out);
  out = await run(["$x=3$\nA", "$y=2$\nB"], "nonsense");
  ok("no usable answer: the first copy stays and the line is marked open", out[0].text === pages[0] && out[0].unsure.length === 1 && out[0].unsure[0].line === 0, out[0]);
  out = await run(new Error("down"), "");
  ok("second reading down: the first copy stands, not called checked", out[0].text === pages[0] && !out[0].checked, out[0]);
  let err = null; try { await ctx.readTwice(["p1"], "w", "", async () => { throw { code: "server_error" }; }); } catch (e) { err = e; }
  ok("both down: the error reaches the caller", err && err.code === "server_error", err);
  const lines = [{ n: 2, text: "$x=8$" }];
  ok("a line looked at again: a certain, similar, different reading counts", (await ctx.rereadLines("p", lines, async () => '<r n="2" sure="yes">$x=3$</r>')).length === 1);
  ok("... an unsure one doesn't", (await ctx.rereadLines("p", lines, async () => '<r n="2" sure="no">$x=3$</r>')).length === 0);
  ok("... nor does another line altogether", (await ctx.rereadLines("p", lines, async () => '<r n="2" sure="yes">Vậy tam giác ABC vuông tại A</r>')).length === 0);
  console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);
})();
