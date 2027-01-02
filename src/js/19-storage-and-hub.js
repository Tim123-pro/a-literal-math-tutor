  // ---------- storage: the viewer's own private space, or this browser as a fallback ----------
  const Store = {
    mode: "none",       // "db" | "local" | "none"
    db: null, lib: null, note: "", uid: null, moved: null,
    chains: new Map(),
    async init() {
      let db = null, user = null, uid = null, canWrite = null;
      try {
        const st = Platform.initStorage ? await Platform.initStorage() : { db: Platform.db, user: Platform.user };
        db = st && st.db ? st.db : null;
        user = st && st.user ? st.user : null;
      } catch (e) { db = null; user = null; }
      try { uid = user && user.id ? await user.id() : null; } catch (e) { uid = null; }
      try { canWrite = user && user.can ? await user.can("data.write") : null; } catch (e) { canWrite = null; }
      if (db && uid && canWrite !== false) {
        this.mode = "db"; this.db = db; this.uid = uid;
        this.lib = db.doc("data/users/" + uid + "/lib");
        this.note = Platform.name === "claude"
          ? "Saved to your Claude account, visible only to you."
          : "Saved on this device (IndexedDB), visible only to you.";
        await this.moveLocalToAccount();
      } else if (localOk()) { this.mode = "local"; this.note = "Saved in this browser only."; }
      else { this.mode = "none"; this.note = "History can't be saved in this view."; }
    },
    queue(key, fn) {
      const prev = this.chains.get(key) || Promise.resolve();
      const next = prev.then(fn, fn);
      this.chains.set(key, next.catch(() => {}));
      return next;
    },
    async fallBack(e) {
      if (this.mode !== "db") return false;
      if (storePermissionError(e)) {
        if (!localOk()) { this.mode = "none"; this.warn("History can't be saved in this view."); return false; }
        this.mode = "local";
        this.warn("Your Claude account can't save here, so history is saved in this browser only.");
        return true;
      }
      // a refused record (too large, or storage is full) is reported; saving carries on for everything else
      if (e && e.code === "quota_exceeded") this.warn(Platform.name === "claude" ? STORE_FULL_ACCOUNT : STORE_FULL_BROWSER);
      else if (e && e.code === "invalid_argument") this.warn(STORE_TOO_LARGE);
      return false;
    },
    warn(msg) { this.note = msg; renderStoreNote(); showStoreAlert(msg); },
    // Everything this browser saved before saving to the account existed is copied into the account once.
    // Nothing the account already has is overwritten, and the browser keeps its copy.
    async moveLocalToAccount() {
      if (this.mode !== "db" || !localOk()) return;
      const flag = "mpt-moved-to-account-" + this.uid;
      let keys = [];
      try { if (localStorage.getItem(flag)) return; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (e) { return; }
      if (!keys.some((k) => /^mpt:(problems$|run:|mechs$|kv:)/.test(k))) { try { localStorage.setItem(flag, "1"); } catch (e) {} return; }
      const moved = { problems: 0, tests: 0, other: 0, failed: 0 };
      const ref = (col, id) => this.lib.collection(col).doc(id);
      const putNew = async (r, body) => { const d = await r.get(); if (d.exists) return false; await r.set(body); return true; };
      const step = async (fn) => { try { await fn(); } catch (e) { if (storePermissionError(e)) throw e; moved.failed++; } };
      try {
        for (const p of lsGet("mpt:problems", [])) {
          if (!p || !p.id) continue;
          const rec = lsGet("mpt:run:" + p.id, null);
          if (rec) await step(async () => { if (await putNew(ref("runs", p.id), fitRecord(rec))) { await ref("problems", p.id).set(p); moved.problems++; } });
        }
        for (const m of Object.values(lsGet("mpt:mechs", {}))) {
          if (m && m.id) await step(async () => { if (await putNew(ref("mechs", m.id), m)) moved.other++; });
        }
        for (const k of keys.filter((x) => x.startsWith("mpt:kv:"))) {
          const key = k.slice(7), v = lsGet(k, null);
          if (v == null) continue;
          await step(async () => {
            if (key === "gw-ws") {
              const d = await ref("kv", key).get();
              await ref("kv", key).set({ v: d.exists ? mergeGradingWs(d.data().v, v) : v });
              moved.other++;
            } else if (/^gw-test-/.test(key) && Array.isArray(v.students) && !v.format) {
              // grading tests saved in a browser carried their students: they are split, as the account needs
              const { test, students } = gwTestRecords(v);
              if (await putNew(ref("kv", key), { v: test })) { for (const [sk, rec] of students) await ref("kv", sk).set({ v: rec }); moved.tests++; }
            } else if (await putNew(ref("kv", key), { v })) moved.other++;
          });
        }
      } catch (e) { await this.fallBack(e); return; }      // the account refused: everything stays in this browser
      if (!moved.failed) { try { localStorage.setItem(flag, "1"); } catch (e) {} }
      if (moved.problems || moved.tests || moved.other || moved.failed) this.moved = moved;
    },
    async listProblems() {
      if (this.mode === "db") {
        try {
          const snap = await this.lib.collection("problems").orderBy("createdAt", "desc").limit(500).get();
          return snap.docs.map((d) => d.data());
        } catch (e) { if (!(await this.fallBack(e))) return []; }
      }
      if (this.mode === "local") return lsGet("mpt:problems", []);
      return [];
    },
    async getRun(id) {
      if (this.mode === "db") {
        try { const d = await this.lib.collection("runs").doc(id).get(); return d.exists ? d.data() : null; }
        catch (e) { if (!(await this.fallBack(e))) return null; }
      }
      if (this.mode === "local") return lsGet("mpt:run:" + id, null);
      return null;
    },
    saveRun(R) {
      const rec = fitRecord(toRecord(R));
      const sum = summaryOf(R);
      History.upsert(sum);
      return this.queue("run:" + R.id, async () => {
        if (this.mode === "db") {
          try {
            await this.lib.collection("runs").doc(R.id).set(rec);
            await this.lib.collection("problems").doc(R.id).set(sum);
            return;
          } catch (e) { if (!(await this.fallBack(e))) return; }
        }
        if (this.mode === "local") {
          lsSet("mpt:run:" + R.id, rec);
          const list = lsGet("mpt:problems", []).filter((p) => p.id !== R.id);
          list.unshift(sum);
          lsSet("mpt:problems", list);
        }
      });
    },
    deleteRun(id) {
      return this.queue("run:" + id, async () => {
        if (this.mode === "db") {
          try { await this.lib.collection("runs").doc(id).delete(); await this.lib.collection("problems").doc(id).delete(); return; }
          catch (e) { if (!(await this.fallBack(e))) return; }
        }
        if (this.mode === "local") {
          try { localStorage.removeItem("mpt:run:" + id); } catch (e) {}
          lsSet("mpt:problems", lsGet("mpt:problems", []).filter((p) => p.id !== id));
        }
      });
    },
    async getKV(key, dflt) {
      if (this.mode === "db") {
        try { const d = await this.lib.collection("kv").doc(key).get(); return d.exists ? d.data().v : dflt; }
        catch (e) { if (!(await this.fallBack(e))) return dflt; }
      }
      if (this.mode === "local") return lsGet("mpt:kv:" + key, dflt);
      return dflt;
    },
    // Like getKV, but tells "nothing saved yet" ({ ok: true, v: undefined }) apart from "could not read" ({ ok: false }),
    // for data that must never be replaced by an empty copy because a read failed.
    async readKV(key) {
      if (this.mode === "db") {
        try { const d = await this.lib.collection("kv").doc(key).get(); return { ok: true, v: d.exists ? d.data().v : undefined }; }
        catch (e) { if (!(await this.fallBack(e))) return { ok: false }; }
      }
      if (this.mode === "local") return { ok: true, v: lsGet("mpt:kv:" + key, undefined) };
      return { ok: true, v: undefined };
    },
    setKV(key, value) {
      // resolves true when the value was saved
      const body = JSON.parse(JSON.stringify(value));
      return this.queue("kv:" + key, async () => {
        if (this.mode === "db") {
          if (byteSize({ v: body }) > 250000) { this.warn(STORE_TOO_LARGE); return false; }
          try { await this.lib.collection("kv").doc(key).set({ v: body }); return true; }
          catch (e) { if (!(await this.fallBack(e))) return false; }
        }
        if (this.mode === "local") return lsSet("mpt:kv:" + key, body);
        return false;
      });
    },
    delKV(key) {
      return this.queue("kv:" + key, async () => {
        if (this.mode === "db") { try { await this.lib.collection("kv").doc(key).delete(); return; } catch (e) { if (!(await this.fallBack(e))) return; } }
        if (this.mode === "local") { try { localStorage.removeItem("mpt:kv:" + key); } catch (e) {} }
      });
    },
    async listMechs() {
      if (this.mode === "db") {
        try { const snap = await this.lib.collection("mechs").limit(1000).get(); return snap.docs.map((d) => d.data()); }
        catch (e) { if (!(await this.fallBack(e))) return []; }
      }
      if (this.mode === "local") return Object.values(lsGet("mpt:mechs", {}));
      return [];
    },
    saveMech(m) {
      const body = JSON.parse(JSON.stringify(m));
      return this.queue("mech:" + m.id, async () => {
        if (this.mode === "db") {
          try { await this.lib.collection("mechs").doc(m.id).set(body); return; }
          catch (e) { if (!(await this.fallBack(e))) return; }
        }
        if (this.mode === "local") { const all = lsGet("mpt:mechs", {}); all[m.id] = body; lsSet("mpt:mechs", all); }
      });
    }
  };
  function localOk() { try { const k = "mpt:probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return true; } catch (e) { return false; } }
  function lsGet(k, dflt) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { Store.warn(STORE_FULL_BROWSER); return false; }
  }
  const STORE_FULL_BROWSER = "This browser's storage is full. Delete old problems in History or old tests in Grading works (back them up first).";
  const STORE_FULL_ACCOUNT = "Your saved space for this app is full. Delete old problems in History or old tests in Grading works.";
  const STORE_TOO_LARGE = "One item was too large to save. Everything else is saved.";
  function storePermissionError(e) { return !!(e && (e.code === "not_granted" || e.code === "revoked" || e.code === "capability_disabled")); }
  // the size the account counts: UTF-8 bytes (Vietnamese letters take 2–3 bytes each)
  function byteSize(x) { return new TextEncoder().encode(typeof x === "string" ? x : JSON.stringify(x)).length; }
  // a browser's grading workspace joined to the one already in the account
  function mergeGradingWs(acc, loc) {
    const out = gwNormWs(JSON.parse(JSON.stringify(acc || gwEmptyWs())));
    const lw = gwNormWs(JSON.parse(JSON.stringify(loc || gwEmptyWs())));
    lw.profiles.forEach((B) => { const P = out.profiles.find((x) => x.id === B.id); if (P) gwMergeProfile(P, B); else out.profiles.push(B); });
    lw.tests.forEach((t) => { if (t && !out.tests.some((x) => x.id === t.id)) out.tests.push(t); });
    out.tests.sort((a, b) => (b.at || 0) - (a.at || 0));
    return out;
  }
  function showStoreAlert(msg) {
    const box = q("#storeAlert"); if (!box) return;
    //<gemini>
    box.removeAttribute("style");
    //</gemini>
    box.dataset.msg = msg;
    box.querySelector("span").textContent = storeText(msg);
    box.hidden = false;
  }
  // A saved document must stay under 256 KB: drop the least useful parts first.
  function fitRecord(rec) {
    const size = () => byteSize(rec);
    if (size() < 240000) return rec;
    rec.toolLog = []; rec.sources = null;
    if (size() < 240000) return rec;
    rec.tracks = rec.tracks.map((tr) => ({ status: tr.status, error: tr.error, steps: tr.steps.map((s) => ({ title: s.title, kind: s.kind, idea: s.idea, statement: s.statement, practice: (s.practice || []).map((p) => ({ q: p.q, hint: p.hint, sol: p.sol })) })) }));
    rec.trimmed = true;
    return rec;
  }
  function storeText(msg) {
    const VI = {
      "Saved to your Claude account, visible only to you.": "Đã lưu vào tài khoản Claude của bạn, chỉ bạn xem được.",
      "Saved on this device (IndexedDB), visible only to you.": "Đã lưu trên thiết bị này (IndexedDB), chỉ bạn xem được.",
      "Saved in this browser only.": "Chỉ lưu trong trình duyệt này.",
      "History can't be saved in this view.": "Không lưu được lịch sử ở chế độ xem này.",
      "Your Claude account can't save here, so history is saved in this browser only.": "Tài khoản Claude không lưu được ở đây, nên lịch sử chỉ lưu trong trình duyệt này.",
      [STORE_FULL_BROWSER]: "Bộ nhớ của trình duyệt đã đầy. Hãy xóa bớt bài cũ trong Lịch sử hoặc bài kiểm tra cũ trong Chấm bài (sao lưu trước).",
      [STORE_FULL_ACCOUNT]: "Chỗ lưu của ứng dụng trong tài khoản đã đầy. Hãy xóa bớt bài cũ trong Lịch sử hoặc bài kiểm tra cũ trong Chấm bài.",
      [STORE_TOO_LARGE]: "Có một mục quá lớn nên không lưu được. Mọi thứ khác vẫn được lưu."
    };
    return uiVi() && VI[msg] ? VI[msg] : msg;
  }
  function renderStoreNote() {
    let t = storeText(Store.note);
    const m = Store.moved;
    if (m && Store.mode === "db") {
      const vi = uiVi();
      const parts = [];
      if (m.problems) parts.push(m.problems + (vi ? " bài đã giải" : m.problems === 1 ? " solved problem" : " solved problems"));
      if (m.tests) parts.push(m.tests + (vi ? " bài kiểm tra đã chấm" : m.tests === 1 ? " graded test" : " graded tests"));
      if (m.other) parts.push(vi ? "kho kiến thức và cách chấm đã học" : "your hub and learned grading");
      if (parts.length) t += " " + (vi ? "Đã chuyển từ trình duyệt này sang tài khoản: " : "Moved from this browser to your account: ") + parts.join(", ") + (vi ? " (trình duyệt vẫn giữ một bản)." : " (the browser keeps a copy).");
      if (m.failed) t += " " + (vi ? m.failed + " mục chưa chuyển được, sẽ thử lại lần sau." : m.failed + " item(s) couldn't be moved yet; they'll be tried again next time.");
    }
    document.querySelectorAll(".store-note").forEach((n) => { n.textContent = t; });
    const box = q("#storeAlert"); if (box && !box.hidden) box.querySelector("span").textContent = storeText(box.dataset.msg || Store.note);
  }

  // ---------- proven-fact cache (Job 7): cross-run LRU store of proven & counterexample claims ----------
  const FactCache = {
    VERSION: 1,
    MAX: 2000,
    MAX_BYTES: 200000,
    ready: false,
    entries: new Map(),
    saveTimer: null,
    async init() {
      this.entries.clear();
      this.ready = true;
      if (Store.mode === "none") return;
      try {
        const res = await Store.readKV("fact-cache");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION || !Array.isArray(v.entries)) return;
        v.entries.slice(-this.MAX).forEach((e) => {
          if (e && e.id && e.key && (e.status === "proven" || e.status === "false")) this.entries.set(e.id, e);
        });
      } catch (e) {}
    },
    ingest(updates) {
      if (!Array.isArray(updates) || !updates.length) return;
      let changed = false;
      updates.forEach((e) => {
        if (!e || !e.id || !e.key) return;
        if (e.status !== "proven" && e.status !== "false") return;
        if (e.status === "false" && !e.counterexample && !e.argmin && !e.evidence) return;
        if (this.entries.has(e.id)) this.entries.delete(e.id);
        this.entries.set(e.id, e);
        changed = true;
      });
      while (this.entries.size > this.MAX) this.entries.delete(this.entries.keys().next().value);
      if (changed) this.saveSoon();
    },
    exportSeed() {
      return { version: this.VERSION, entries: [...this.entries.values()] };
    },
    saveSoon() {
      if (Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const arr = [...this.entries.values()];
        while (arr.length > 10 && byteSize({ version: this.VERSION, entries: arr }) > this.MAX_BYTES) arr.shift();
        Store.setKV("fact-cache", { version: this.VERSION, entries: arr });
      }, 600);
    },
    // Build a concise "ALREADY PROVEN (do not re-derive): ..." block (<= maxChars, default 600) for Claude prompts
    relevantBlock(R, maxChars) {
      const cap = maxChars || 600;
      const lines = [];
      const seen = new Set();
      const add = (text) => {
        const s = String(text || "").replace(/\s+/g, " ").trim();
        if (!s || seen.has(s.toLowerCase())) return;
        seen.add(s.toLowerCase());
        lines.push("- " + s);
      };
      // 1. Proven facts from this run's solver
      if (R && R.solver && Array.isArray(R.solver.results)) {
        R.solver.results.forEach((r, i) => {
          const t = (R.solver.tasks && R.solver.tasks[i]) || {};
          if (r && r.status === "proven" && (t.goal || t.plain)) {
            const how = r.theorem_chain && r.theorem_chain.theorem_name ? r.theorem_chain.theorem_name : (r.certificate || "exact");
            add((t.goal || t.plain) + " [" + how + "]");
          }
        });
      }
      // 2. Proven facts from this run's step check
      if (R && R.steps && Array.isArray(R.steps.steps)) {
        R.steps.steps.forEach((st) => {
          if (st && st.status === "proven" && st.task && st.task.goal) {
            add(st.task.goal + (st.certificate ? " [" + st.certificate + "]" : ""));
          }
        });
      }
      // 3. Relevant proven facts from cross-run FactCache matching non-trivial tokens in the problem
      const prob = String((R && R.ctx && (R.ctx.problemRaw || R.ctx.problem)) || "").toLowerCase();
      if (prob && this.entries.size) {
        const normToks = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length >= 2));
        const pToks = normToks(prob);
        const rev = [...this.entries.values()].reverse();
        for (const e of rev) {
          if (lines.length >= 6) break;
          if (e.status !== "proven" || !e.goal) continue;
          const gNorm = e.goal.toLowerCase().replace(/\s+/g, "");
          const pNorm = prob.replace(/\s+/g, "");
          let match = gNorm.length >= 5 && pNorm.includes(gNorm);
          if (!match) {
            const gToks = normToks(e.goal);
            let overlap = 0;
            gToks.forEach((w) => { if (pToks.has(w)) overlap++; });
            match = gToks.size >= 2 && overlap >= Math.min(3, gToks.size);
          }
          if (match) add(e.goal + (e.certificate ? " [" + e.certificate + "]" : ""));
        }
      }
      if (!lines.length) return "";
      const head = "ALREADY PROVEN (do not re-derive):";
      let out = head;
      for (const l of lines) {
        if (out.length + 1 + l.length > cap) break;
        out += "\n" + l;
      }
      return out === head ? "" : out;
    }
  };

  // ---------- KB prerequisites graph & reusable theorem tracks (Job 9) ----------
  const KBPrereqs = {
    graph: null,
    byName: null,
    load() {
      if (this.graph) return this.graph;
      this.graph = {};
      this.byName = new Map();
      try {
        const elKb = q("#kb-prereqs");
        if (elKb && elKb.textContent) this.graph = JSON.parse(elKb.textContent) || {};
      } catch (e) { this.graph = {}; }
      Object.entries(this.graph).forEach(([id, info]) => {
        if (!info) return;
        [info.en, info.vi, id].forEach((nm) => {
          const k = Hub.norm(nm);
          if (k) this.byName.set(k, id);
        });
      });
      return this.graph;
    },
    resolveId(name) {
      this.load();
      if (!name) return null;
      if (this.graph[name]) return name;
      const n = Hub.norm(name);
      if (!n) return null;
      if (this.byName.has(n)) return this.byName.get(n);
      for (const [k, id] of this.byName.entries()) {
        if (n.length >= 5 && (k.includes(n) || n.includes(k))) return id;
      }
      return null;
    },
    label(id, vi) {
      this.load();
      const info = this.graph[id];
      return info ? (vi ? (info.vi || info.en) : (info.en || info.vi)) : id;
    },
    // Topologically order theorems with their KB `uses` prerequisites first; drop prerequisites already in coveredSet.
    orderWithPrereqs(items, coveredSet, vi) {
      this.load();
      const ordered = [];
      const seen = new Set();
      const dropped = [];
      const addItem = (name, kbId, isPrereq) => {
        const norm = Hub.norm(name);
        const key = kbId || norm;
        if (!key || seen.has(key)) return;
        if (isPrereq && coveredSet && (coveredSet.has(norm) || (kbId && coveredSet.has(kbId)))) {
          dropped.push(name);
          seen.add(key);
          return;
        }
        seen.add(key);
        ordered.push({ name, kbId: kbId || null, isPrereq: !!isPrereq });
      };
      const visitKb = (id, isPrereq, visiting) => {
        if (!id || !this.graph[id] || visiting.has(id)) return;
        visiting.add(id);
        (this.graph[id].uses || []).forEach((dep) => visitKb(dep, true, visiting));
        visiting.delete(id);
        addItem(this.label(id, vi), id, isPrereq);
      };
      (items || []).forEach((raw) => {
        const name = typeof raw === "string" ? raw : (raw && raw.name) || "";
        const kbId = (raw && raw.kbId) || this.resolveId(name);
        if (kbId && this.graph[kbId]) {
          visitKb(kbId, false, new Set());
        } else if (name) {
          addItem(name, null, false);
        }
      });
      return { theorems: ordered, dropped };
    }
  };

  function trackLevelKey(ctx) {
    const raw = String((ctx && ((ctx.profile && ctx.profile.summary) || ctx.bg)) || "").toLowerCase().trim();
    if (!raw) return "general";
    const m = raw.match(/(?:grade|lop|lớp)\s*(\d{1,2})/);
    if (m) return "g" + m[1];
    if (/olympiad|imo|hsg|chuyên|chuyen/.test(raw)) return "olympiad";
    return "lv-" + hashStr(raw.slice(0, 120));
  }

  const PathTracks = {
    VERSION: 1,
    MAX: 40,
    MAX_BYTES: 200000,
    ready: false,
    entries: new Map(),
    saveTimer: null,
    keyFor(name, lang, level) {
      const kbId = KBPrereqs.resolveId(name);
      const base = kbId || Hub.norm(name);
      const l = /vietnamese/i.test(String(lang || "")) ? "vi" : "en";
      return base ? (base + "|" + l + "|" + String(level || "general")) : "";
    },
    async init() {
      this.entries.clear();
      this.ready = true;
      if (Store.mode === "none") return;
      try {
        const res = await Store.readKV("path-tracks");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION || !Array.isArray(v.entries)) return;
        v.entries.slice(-this.MAX).forEach((e) => {
          if (e && e.key && Array.isArray(e.steps) && e.steps.length) this.entries.set(e.key, e);
        });
      } catch (e) {}
    },
    get(name, lang, level) {
      const k = this.keyFor(name, lang, level);
      if (!k || !this.entries.has(k)) return null;
      const e = this.entries.get(k);
      // LRU refresh
      this.entries.delete(k);
      this.entries.set(k, e);
      return e;
    },
    put(name, lang, level, steps, mcqs) {
      const k = this.keyFor(name, lang, level);
      if (!k || !Array.isArray(steps) || !steps.length) return;
      const kbId = KBPrereqs.resolveId(name);
      const rec = {
        key: k,
        name: String(name || ""),
        kbId: kbId || null,
        lang: /vietnamese/i.test(String(lang || "")) ? "vi" : "en",
        level: String(level || "general"),
        steps: JSON.parse(JSON.stringify(steps)),
        mcqs: Array.isArray(mcqs) ? JSON.parse(JSON.stringify(mcqs.map((m) => ({
          topic: m.topic, q: m.q, options: m.options, correct: m.correct, why: m.why
        })))) : [],
        savedAt: Date.now()
      };
      if (this.entries.has(k)) this.entries.delete(k);
      this.entries.set(k, rec);
      while (this.entries.size > this.MAX) this.entries.delete(this.entries.keys().next().value);
      this.saveSoon();
    },
    coveredSet(lang, level) {
      const set = new Set();
      const l = /vietnamese/i.test(String(lang || "")) ? "vi" : "en";
      for (const e of this.entries.values()) {
        if (e.lang === l && (!level || e.level === level || e.level === "general")) {
          if (e.kbId) set.add(e.kbId);
          const n = Hub.norm(e.name);
          if (n) set.add(n);
        }
      }
      for (const m of Hub.mechs.values()) {
        if (m && m.uses && m.uses.length && m.chain && m.chain.length) {
          const n = Hub.norm(m.name);
          if (n) set.add(n);
          const kbId = KBPrereqs.resolveId(m.name);
          if (kbId) set.add(kbId);
        }
      }
      return set;
    },
    saveSoon() {
      if (Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const arr = [...this.entries.values()];
        while (arr.length > 4 && byteSize({ version: this.VERSION, entries: arr }) > this.MAX_BYTES) arr.shift();
        Store.setKV("path-tracks", { version: this.VERSION, entries: arr });
      }, 400);
    }
  };

  // ---------- the hub: every mechanic used across problems ----------
  const Hub = {
    mechs: new Map(),
    norm(s) {
      return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .replace(/\$[^$]*\$/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    },
    idFor(name) {
      const hit = this.findByName(name);
      if (hit) return hit.id;
      const slug = this.norm(name).replace(/ /g, "-").slice(0, 60) || "mechanic";
      return "m-" + slug;
    },
    findByName(name) {
      const n = this.norm(name);
      if (!n) return null;
      for (const m of this.mechs.values()) if (this.norm(m.name) === n) return m;
      return null;
    },
    get(id, name) {
      let m = this.mechs.get(id);
      if (!m) {
        m = { id, name: name || id, summary: "", statement: "", chain: [], uses: [], quiz: { right: 0, wrong: 0 }, practiced: 0, extra: [], firstSeen: Date.now(), lastSeen: Date.now() };
        this.mechs.set(id, m);
      }
      return m;
    },
    save(m) { if (Store.mode !== "none") Store.saveMech(m); renderHubSoon(); },
    recordUse(R) {
      if (!R || R.demo || !R.view.plan) return;
      R.view.plan.theorems.forEach((th, t) => {
        const id = R.mechMap[t] || this.idFor(th.name);
        R.mechMap[t] = id;
        const info = (R.mechInfo && R.mechInfo[t]) || {};
        const m = this.get(id, info.name || th.name);
        if (!m.statement) m.statement = th.statement;
        const tr = R.view.tracks[t];
        const thmStep = tr && tr.steps.length ? tr.steps[tr.steps.length - 1] : null;
        if (!m.summary) m.summary = info.summary || (thmStep && thmStep.idea) || "";
        if (tr && tr.status === "done" && tr.steps.length) m.chain = tr.steps.map((s) => s.title);
        else if (!m.chain.length) m.chain = th.chain.concat([th.name]);
        const use = { pid: R.id, title: R.title, at: Date.now(), used: th.used || "" };
        m.uses = [use].concat(m.uses.filter((u) => u.pid !== R.id)).slice(0, 60);
        m.lastSeen = Date.now();
        this.save(m);
      });
    },
    recordQuiz(id, ok) {
      const m = this.mechs.get(id);
      if (!m) return;
      if (ok) m.quiz.right++; else m.quiz.wrong++;
      m.lastSeen = Date.now();
      this.save(m);
      try { if (typeof Learner !== "undefined") Learner.recordSignal(id, { score: ok ? 1 : 0, level: "quiz", name: m.name }); } catch (e) {}
    },
    recordPractice(name, summary, items, R) {
      const id = this.idFor(name);
      const m = this.get(id, name);
      if (!m.summary && summary) m.summary = summary;
      m.practiced += items.length;
      m.extra = m.extra.concat(items.map((p) => ({ q: p.q, hint: p.hint, sol: p.sol, at: Date.now() }))).slice(-12);
      if (R && !R.demo) m.uses = m.uses.some((u) => u.pid === R.id) ? m.uses : [{ pid: R.id, title: R.title, at: Date.now(), used: "" }].concat(m.uses).slice(0, 60);
      m.lastSeen = Date.now();
      this.save(m);
      try { if (typeof Learner !== "undefined") Learner.stateFor(m.id, m.name); } catch (e) {}
      return m;
    }
  };

  // ---------- interface language: menu, page heads and page intros follow "Explanations in" ----------
  // the interface language (top bar); the explanations follow "Explanations in" (el.lang)
  const uiVi = () => { const u = q("#uiLang"); return u ? u.value === "vi" : !!(el.lang && el.lang.value === "vi"); };
  const uiL = (vi, en) => (uiVi() ? vi : en);
  const UI_VI = {
    tagline: "Giải bài khó, rồi học từng bước một, bắt đầu từ những gì bạn đã biết.",
    navPages: "Trang",
    navSolve: "Giải bài", navHistory: "Lịch sử", navHub: "Kho kiến thức", navGrading: "Chấm bài",
    histTitle: "Lịch sử",
    histIntro: "Mọi bài bạn đã giải ở đây. Mở một bài để xem lại lời giải, các bước và bài kiểm tra nhanh.",
    search: "Tìm kiếm", histSearchPh: "Tìm theo đề bài hoặc định lý, kỹ thuật",
    gradingTitle: "Chấm bài",
    hubTitle: "Kho định lý và kỹ thuật",
    hubIntro: "Mọi định lý và kỹ thuật mà các bài của bạn đã dùng: cách xây dựng, gặp ở bài nào, kết quả kiểm tra nhanh và bài luyện thêm.",
    hubSearchPh: "Tìm định lý, kỹ thuật",
    sort: "Sắp xếp", sortReview: "Cần ôn lại", sortUsed: "Dùng nhiều nhất", sortRecent: "Gặp gần đây", sortWeak: "Cần luyện thêm",
    teachNewMethod: "Dạy em một phương pháp mới",
    bgLabel: "Những gì bạn đã học",
    modeLegend: "Mức độ suy nghĩ",
    prefTheme: "Giao diện", themeSystem: "Theo thiết bị", themeLight: "Sáng", themeDark: "Tối", prefLang: "Ngôn ngữ",
    modeFast: "⚡ Nhanh", modeFastNote: "Bài tính toán, đại số trong khoảng 20 giây. Máy kiểm tra đáp án.",
    modeNormal: "⚖️ Bình thường", modeNormalNote: "Lời giải đầy đủ, kiểm từng bước. Mất vài phút.",
    modeDeep: "🧠 Suy nghĩ sâu", modeDeepNote: "Giải chắc trước theo đường của chế độ Bình thường (kèm chương trình SymPy), chỉ khi chưa đạt mới thử cách khác, rồi làm đẹp lời giải đã đúng. Thường tốn khoảng 1–2 lượt Bình thường; tối đa 24 lượt gọi.",
    modeGeoHint: "Bài hình học thường giải tốt hơn ở chế độ Bình thường.",
    presentLabel: "Cách trình bày lời giải", presentKey: "Đáp án thi vào lớp 10", presentDetail: "Giải thích chi tiết",
    pureGeo: "Lời giải: hình học thuần (không toạ độ, vectơ, số phức)",
    checkTitle: "Kiểm chứng", checkIssues: "Lỗi người kiểm tra tìm thấy", checkDone: "Những gì đã được kiểm tra", checkTools: "Máy tính toán và phép thử số chạy trong trình duyệt", checkSources: "Nguồn trên web",
    matsAdd: "Thêm tài liệu của bạn",
    matsHint: "Sách giáo khoa, đề cương hay vở ghi (PDF, Word, ảnh, văn bản). Bài sẽ được giải bằng chính những gì tài liệu dạy. PDF đánh máy và tệp Word được đọc miễn phí; ảnh và trang quét do " + BRAND + " đọc.",
    setModel: "Mô hình",
    setLang: "Ngôn ngữ lời giải",
    setUseAG: "Dùng máy chứng minh toán học",
    porismCredit: "Những điều máy AlphaGeometry 2 chưa chứng minh được còn được chuyển cho porism, chương trình chứng minh hình học của Andrei Vasile Ciubara (giấy phép MIT), cũng chạy trong trình duyệt của bạn; mỗi chứng minh nó tìm được đều được kiểm tra từng dòng rồi mới tính.",
    setUseAGDesc: "Máy suy luận hình học AlphaGeometry 2 cố gắng chứng minh các bài toán hình học: nhận biết các định lý quen thuộc theo tên (đường thẳng Simson, Miquel, đường tròn chín điểm, đường thẳng Euler, Ceva, Menelaus, …), thử thêm điểm phụ theo thứ tự học được từ dữ liệu huấn luyện rồi đến các gợi ý của " + BRAND + "; chỗ nào máy chưa chứng minh được thì porism, một máy chứng minh thứ hai, tìm tiếp; đồng thời kiểm tra các bước chính trong lời giải. Những bài không biểu diễn được bằng hình học thuần (độ dài số, diện tích, lượng giác, bất đẳng thức, quỹ tích) và các bài “chứng minh … ≥ …” sẽ chuyển sang máy đại số (SymPy) để chứng minh bất đẳng thức — kể cả bài có căn bậc hai, căn bậc ba — bằng thư viện 134 bổ đề đã kiểm chứng (AM-GM, Cauchy–Schwarz, Hölder, Schur, …), và kiểm tra từng bước bất đẳng thức trong lời giải, đưa ra phản ví dụ nếu có bước sai. Bất đẳng thức đối xứng ba biến có căn có thể được chứng minh bằng phương pháp SOS (tổng bình phương) với chứng chỉ chính xác. Những bài đã giải được trước đây (cùng các bổ đề trong lời giải) được nhận ra nhờ kho lời giải đã kiểm chứng, và được kiểm tra lại trước khi dùng. Cả hai đều chạy ngay trong trình duyệt; lần dùng đầu tải khoảng 10–20 MB.",
    setRoutine: "Máy tự giải bài dạng quen thuộc",
    setRoutineDesc: "Phương trình bậc hai, trùng phương, hệ thức Vi-ét, tìm tham số m…: máy trong trình duyệt tự giải theo mẫu đáp án và kiểm lại, không tốn lượt gọi " + BRAND + ". Dùng ở chế độ Nhanh, và ở chế độ Bình thường với kiểu đáp án thi vào lớp 10, khi ô “Những gì bạn đã học” để trống hoặc chỉ ghi lớp 9 trở lên. Bài có điều kiện lạ vẫn do " + BRAND + " giải. Tắt: mọi bài đều do " + BRAND + " giải.",
    setUseWeb: "Tìm kiếm trên web",
    setUseWebDesc: "Bật: trước khi giải, ứng dụng tìm lời giải tham khảo của bài toán và chương trình học của bạn. Trong khi giải (chế độ Bình thường và Suy nghĩ sâu), ứng dụng chỉ tìm thêm khi cả " + BRAND + " lẫn máy chứng minh thật sự bí ở một bước, để tra cứu bổ đề, công thức hay kết quả quen thuộc còn thiếu; máy chứng minh sẽ kiểm tra kết quả tìm được trước khi dùng, và việc tìm kiếm luôn nằm trong giới hạn token của lượt giải. Chế độ Nhanh không tìm kiếm trong khi giải. Tắt (không dùng web): không tra cứu trực tuyến, lời giải thể hiện đúng năng lực tự giải của " + BRAND + " và các máy chứng minh.",
    setExamStyle: "Trình bày hình học theo chuẩn bài thi",
    setExamStyleDesc: "Dùng với chế độ “Giải thích chi tiết” (kiểu đáp án thi vào lớp 10 luôn trình bày hình học theo cách này). Bài giải hình học được viết như đáp án mẫu trên giấy thi ở Việt Nam: có hình vẽ trước, rồi giải từng câu a), b), c) từng dòng, ghi rõ căn cứ trong ngoặc sau mỗi khẳng định, dùng dấu ngoặc nhọn cho phần “Xét … có:” và đánh số kết quả (1), (2) để dẫn lại ở sau. Bạn có thể tải bài giải về dưới dạng PDF.",
    setAltSol: "Thêm cách giải thứ hai",
    setAltSolDesc: "Sau lời giải ngắn nhất, đưa thêm một cách giải khác hẳn về ý tưởng (không chỉ diễn đạt lại), cũng trình bày ngắn gọn nếu có. Cách thứ hai được viết trong cùng một lượt gọi nên ít tốn thêm hạn mức. Không áp dụng với kiểu đáp án thi vào lớp 10 vì đáp án chỉ có đúng một lời giải.",
    setExamPoints: "Hiện biểu điểm",
    setExamPointsDesc: "Ở kiểu trình bày bài thi và đáp án thi vào lớp 10, mỗi câu sẽ ghi rõ số điểm, ví dụ (1,0 điểm), và mỗi ý chính ghi mức điểm tương ứng, ví dụ (0,25đ), giống đáp án chính thức của PTNK và Sở GD-ĐT TP.HCM.",
    setAutoPath: "Tự động tạo lộ trình học",
    setAutoPathDesc: "Tắt: sau khi giải xong, bạn nhận ngay lời giải đã kiểm chứng; lộ trình học (các định lý và từng bước xây dựng) chỉ được tạo khi bạn bấm “Tạo lộ trình học”. Cách này tiết kiệm khoảng một nửa hạn mức cho mỗi bài.",
    setSaveUsage: "Tiết kiệm hạn mức cho các việc nhỏ",
    setSaveUsageDesc: Platform.name === "claude"
      ? "Khi bạn chọn Opus hoặc Fable, các việc nhỏ (đọc nền tảng kiến thức, tạo bài luyện thêm, chấm bài làm của bạn, trích xuất các bước chứng minh cho máy kiểm tra) sẽ dùng Sonnet 5.5. Việc giải bài và kiểm chứng luôn dùng đúng mô hình bạn chọn; việc lập lộ trình cũng vậy, trừ khi tiếp nối sau chế độ Nhanh. Riêng chế độ Nhanh luôn dùng Sonnet 5.5 với mức suy luận thấp."
      : "Khi bạn chọn Mạnh nhất hiện có hoặc dòng Pro, các việc nhỏ (đọc nền tảng kiến thức, tạo bài luyện thêm, chấm bài làm của bạn, trích xuất các bước chứng minh cho máy kiểm tra) sẽ dùng dòng Flash nhanh hơn. Việc giải bài và kiểm chứng luôn dùng đúng mô hình bạn chọn; việc lập lộ trình cũng vậy, trừ khi tiếp nối sau chế độ Nhanh. Riêng chế độ Nhanh dùng dòng Flash với mức suy luận thấp.",
    setSelfTestBtn: "Kiểm tra các máy chứng minh",
    setSelfTestSum: "Chạy thử AlphaGeometry 2 và máy đại số trên 23 bài toán mẫu ngay trong trình duyệt. Không tốn hạn mức " + BRAND + " của bạn.",
    setAccountHint: Platform.name === "claude"
      ? "Chạy bằng chính tài khoản Claude của bạn. Nếu gói của bạn không có mô hình đã chọn, mô hình gần nhất sẽ trả lời và trang sẽ báo cho bạn biết. Một lượt giải mất vài phút vì mọi lời giải đều được kiểm chứng và mọi định lý đều được xây dựng từng bước."
      : "Chạy qua máy chủ Gemini API có giới hạn dùng hằng ngày. Các máy chứng minh toán học chạy ngay trong trình duyệt và kiểm chứng lời giải độc lập với Gemini. Một lượt giải mất vài phút vì mọi lời giải đều được kiểm chứng và mọi định lý đều được xây dựng từng bước.",
    webStatusChecking: "Đang kiểm tra trình kết nối tìm kiếm web…",
    webStatusNeedsClaude: Platform.name === "claude" ? "Cần mở trên Claude." : "Cần kết nối với máy chủ " + BRAND + ".",
    webStatusUnavailable: "Tìm kiếm web không khả dụng trong chế độ xem này. Lời giải vẫn được kiểm tra hai lần.",
    webStatusMissing: Platform.name === "claude" ? "Thêm Parallel Search trong Cài đặt claude.ai → Connectors để bật tính năng này." : "Tìm kiếm web chưa được bật trên máy chủ Gemini.",
    webStatusReauth: Platform.name === "claude" ? "Kết nối lại Parallel Search trong Cài đặt claude.ai → Connectors." : "Cần kết nối lại tìm kiếm web trên máy chủ Gemini.",
    webStatusReady: Platform.name === "claude" ? "Dùng trình kết nối Parallel Search của bạn. Lần tìm kiếm đầu tiên sẽ hỏi quyền." : "Dùng tính năng tìm kiếm Google Search tích hợp của Gemini.",
    webStatusMaybe: Platform.name === "claude" ? "Dùng trình kết nối Parallel Search của bạn nếu đã kết nối." : "Dùng tính năng tìm kiếm Google Search của Gemini khi có mạng."
  };
  //<gemini> the texts above that name Gemini models, for today's models (the Claude build stays byte for byte the same)
  if (Platform.name !== "claude") UI_VI.setSaveUsageDesc = "Khi bạn chọn Mạnh nhất hiện có, Carbon, Neon hoặc dòng Pro, các việc nhỏ (đọc nền tảng kiến thức, tạo bài luyện thêm, chấm bài làm của bạn, trích xuất các bước chứng minh cho máy kiểm tra) sẽ dùng một mô hình nhanh (Helium, Hydrogen hoặc Flash). Việc giải bài và kiểm chứng luôn dùng đúng mô hình bạn chọn; việc lập lộ trình cũng vậy, trừ khi tiếp nối sau chế độ Nhanh. Riêng chế độ Nhanh luôn dùng mô hình nhanh với mức suy luận thấp.";
  //</gemini>
  const MODEL_NOTE_VI = {
    "claude-opus-5-5": "Suy luận cẩn thận. Khuyên dùng cho bài khó.",
    "claude-fable-5-2": "Mô hình mạnh nhất. Chậm hơn và tốn nhiều hạn mức hơn.",
    "claude-opus-5": "Phiên bản Opus trước đó.",
    "claude-sonnet-5-5": "Nhanh hơn. Phù hợp với đa số bài tập ở trường.",
    "claude-haiku-5-5": "Nhanh nhất, nhưng dễ sai hơn ở các bài khó.",
    "inherit": "Dùng đúng mô hình bạn đang chọn trong cuộc trò chuyện " + BRAND + "."
  };
  let webStatusKey = "webStatusChecking";
  const WEB_STATUS_EN = {
    webStatusChecking: "Checking for a web search connector…",
    webStatusNeedsClaude: "Needs " + BRAND + ".",
    webStatusUnavailable: "Web search isn't available in this view. Solutions are still checked twice.",
    webStatusMissing: Platform.name === "claude" ? "Add Parallel Search in claude.ai Settings → Connectors to turn this on." : "Web search isn't configured on this Gemini server.",
    webStatusReauth: Platform.name === "claude" ? "Reconnect Parallel Search in claude.ai Settings → Connectors." : "Web search needs to be reconnected on the Gemini server.",
    webStatusReady: Platform.name === "claude" ? "Uses your Parallel Search connector. The first search asks your permission." : "Uses Gemini Google Search grounding.",
    webStatusMaybe: Platform.name === "claude" ? "Uses your Parallel Search connector if it's connected." : "Uses Gemini Google Search grounding when online."
  };
  function setWebStatus(key, warn) {
    webStatusKey = key;
    if (!el.webStatus) return;
    el.webStatus.textContent = uiVi() && UI_VI[key] ? UI_VI[key] : (WEB_STATUS_EN[key] || "");
    if (warn !== undefined) el.webStatus.className = warn ? "warn" : "";
  }
  function uiSet(node, attr, key) {
    // the English original is read from the page the first time and kept on the node
    const en = node.__en || (node.__en = {});
    if (!(attr in en)) en[attr] = attr === "text" ? node.textContent : node.getAttribute(attr);
    const v = uiVi() && UI_VI[key] ? UI_VI[key] : en[attr];
    if (attr === "text") node.textContent = v; else node.setAttribute(attr, v);
  }
  // "Cách trình bày lời giải": the answer key by default in Vietnamese, the detailed explanation in English,
  // until the student picks one (then their choice is remembered)
  function presentChoice() { try { const v = localStorage.getItem("mpt-present"); return v === "key" || v === "detail" ? v : ""; } catch (e) { return ""; } }
  function syncPresent() {
    if (!el.presentSel) return;
    el.presentSel.value = presentChoice() || (uiVi() ? "key" : "detail");
  }
  function applyUiLang() {
    document.documentElement.lang = uiVi() ? "vi" : "en";
    syncPresent();
    document.querySelectorAll("[data-i18n]").forEach((n) => uiSet(n, "text", n.dataset.i18n));
    const av = document.getElementById("appVersion");
    if (av) av.textContent = "Math Path Tutor " + APP_VERSION + " · " + (uiVi() ? "Máy tính toán làm việc cùng " : "Engines working with ") + BRAND;
    if (typeof renderGeminiAbout === "function") renderGeminiAbout();
    if (typeof syncFirstRunLabels === "function") syncFirstRunLabels();
    if (el.settingsToggle && el.settings) el.settingsToggle.textContent = el.settings.hidden ? uiL("Cài đặt", "Settings") : uiL("Ẩn cài đặt", "Hide settings");
    if (el.webStatus) setWebStatus(webStatusKey);
    if (typeof renderModelChoice === "function") renderModelChoice();
    else if (el.modelHint) { const m = modelInfo(); el.modelHint.textContent = uiVi() && (m.noteVi || MODEL_NOTE_VI[m.id]) ? (m.noteVi || MODEL_NOTE_VI[m.id]) : m.note; }
    document.querySelectorAll("[data-i18n-ph]").forEach((n) => uiSet(n, "placeholder", n.dataset.i18nPh));
    document.querySelectorAll("[data-i18n-aria]").forEach((n) => uiSet(n, "aria-label", n.dataset.i18nAria));
    document.querySelectorAll("[data-i18n-title]").forEach((n) => uiSet(n, "title", n.dataset.i18nTitle));   // e.g. the modes' notes (a tooltip, no line)
    renderStoreNote();
  }

