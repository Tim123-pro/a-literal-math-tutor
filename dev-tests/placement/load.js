// The placement test and the learner without the page (node). Used by simulate.js and ../test_placement.js.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const map = JSON.parse(read("src/data/topic-map.json"));
const kb = JSON.parse(read("src/data/kb-prereqs.json"));
const bank = JSON.parse(read("src/data/placement-bank.json"));
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return src.slice(i, j); };
const kbSrc = cut(read("src/js/19-storage-and-hub.js"), "  const KBPrereqs = {", "  function trackLevelKey");
function app(kv) {
  kv = kv || {};
  const mechs = new Map();
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const data = { "#kb-prereqs": kb, "#topic-map": map, "#placement-bank": bank };
  const ctx = {
    kv,
    Store: { mode: "local", readKV: async (k) => ({ ok: true, v: kv[k] === undefined ? undefined : JSON.parse(JSON.stringify(kv[k])) }), setKV: async (k, v) => { kv[k] = JSON.parse(JSON.stringify(v)); return true; } },
    Hub: { mechs, norm, findByName: (n) => [...mechs.values()].find((m) => norm(m.name) === norm(n)) || null, idFor: (n) => "m-" + norm(n).replace(/ /g, "-") },
    q: (sel) => data[sel] ? { textContent: JSON.stringify(data[sel]) } : null,
    byteSize: (x) => JSON.stringify(x).length, setTimeout: (f) => { ctx.timers.push(f); return ctx.timers.length; }, clearTimeout: (i) => { if (i) ctx.timers[i - 1] = null; }, timers: []
  };
  // A function in this context, not a new one: global names are slow to read in a new vm context
  const names = ["kv", "Store", "Hub", "q", "byteSize", "setTimeout", "clearTimeout"];
  Object.assign(ctx, vm.runInThisContext("(function (" + names.join(", ") + ") {" + kbSrc + read("src/js/22-learner.js") + read("src/js/22b-placement.js") +
    "\nreturn { L: Learner, TM: TopicMap, P: Placement }; })")(...names.map((n) => ctx[n])));
  ctx.flush = () => { const t = ctx.timers; ctx.timers = []; t.forEach((f) => f && f()); };
  return ctx;
}
module.exports = { app, map, kb, bank, read };
