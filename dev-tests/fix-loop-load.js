// The learner, placement test, mistake log and mistake loop without the page (node).
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DATA = { "#kb-prereqs": read("src/data/kb-prereqs.json"), "#topic-map": read("src/data/topic-map.json"), "#placement-bank": read("src/data/placement-bank.json") };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return s.slice(i, j); };
const SRC = cut(read("src/js/19-storage-and-hub.js"), "  const KBPrereqs = {", "  function trackLevelKey") + ["22-learner", "22b-placement", "24-mistakes", "24b-fix-loop"].map((f) => read("src/js/" + f + ".js")).join("\n");
function app(o) {
  o = o || {};
  const kv = o.kv || {}, mechs = new Map(), timers = [];
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const env = {
    Store: { mode: "local", readKV: async (k) => ({ ok: true, v: kv[k] === undefined ? undefined : JSON.parse(JSON.stringify(kv[k])) }), setKV: async (k, v) => { kv[k] = JSON.parse(JSON.stringify(v)); return true; } },
    Hub: { mechs, norm, findByName: (n) => [...mechs.values()].find((m) => norm(m.name) === norm(n)) || null, idFor: (n) => "m-" + norm(n).replace(/ /g, "-") },
    q: (sel) => (DATA[sel] ? { textContent: DATA[sel] } : null),
    byteSize: (x) => JSON.stringify(x).length, setTimeout: (f) => timers.push(f), clearTimeout: (i) => { if (i) timers[i - 1] = null; },
    uiVi: () => o.vi !== false, renderHubSoon: () => {}, BRAND: "Claude", SCHEMAS: {}, sample: o.sample || null, lightOpts: (x) => x, errorCopy: (e) => String(e && e.message || e), el: {},
    parseJsonTag: (t, name) => { const m = String(t).match(new RegExp("<" + name + ">([\\s\\S]*?)</" + name + ">")); try { return JSON.parse(m[1]); } catch (e) { return null; } }
  };
  const names = Object.keys(env);
  const A = vm.runInThisContext("(function (" + names.join(",") + ") {" + SRC + "\nreturn { L: Learner, TM: TopicMap, P: Placement, M: Mistakes, F: FixLoop }; })")(...names.map((n) => env[n]));
  return Object.assign(A, { kv, mechs, Hub: env.Hub, flush: () => timers.splice(0).forEach((f) => f && f()) });
}
module.exports = { app, read };
