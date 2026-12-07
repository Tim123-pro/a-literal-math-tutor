  // ---------- storage: the viewer's own private space, or this browser as a fallback ----------
  const Store = {
    mode: "none",       // "db" | "local" | "none"
    db: null, lib: null, note: "",
    chains: new Map(),
    async init() {
      let db = null, user = null, uid = null, canWrite = null;
      const hasClaude = !!(window.claude && window.claude.use);
      try { db = hasClaude ? await window.claude.use("db") : null; } catch (e) { db = null; }
      try { user = hasClaude ? await window.claude.use("user") : null; } catch (e) { user = null; }
      try { uid = user && user.id ? await user.id() : null; } catch (e) { uid = null; }
      try { canWrite = user && user.can ? await user.can("data.write") : null; } catch (e) { canWrite = null; }
      if (db && uid && canWrite !== false) {
        this.mode = "db"; this.db = db;
        this.lib = db.doc("data/users/" + uid + "/lib");
        this.note = "Saved to your Claude account, visible only to you.";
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
      if (e && (e.code === "invalid_argument" || e.code === "not_granted" || e.code === "revoked" || e.code === "capability_disabled")) {
        if (!localOk()) { this.mode = "none"; this.note = "History can't be saved in this view."; renderStoreNote(); return false; }
        this.mode = "local";
        this.note = "Your Claude account can't save here, so history is saved in this browser only.";
        renderStoreNote();
        return true;
      }
      if (e && e.code === "quota_exceeded") { this.note = "Storage is full. Delete some old problems in History."; renderStoreNote(); }
      return false;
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
    setKV(key, value) {
      const body = JSON.parse(JSON.stringify(value));
      return this.queue("kv:" + key, async () => {
        if (this.mode === "db") {
          try { await this.lib.collection("kv").doc(key).set({ v: body }); return; }
          catch (e) { if (!(await this.fallBack(e))) return; }
        }
        if (this.mode === "local") lsSet("mpt:kv:" + key, body);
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
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { Store.note = "This browser's storage is full. Delete some old problems in History."; renderStoreNote(); }
  }
  // A saved document must stay under 256 KB: drop the least useful parts first.
  function fitRecord(rec) {
    const size = () => JSON.stringify(rec).length;
    if (size() < 240000) return rec;
    rec.toolLog = []; rec.sources = null;
    if (size() < 240000) return rec;
    rec.tracks = rec.tracks.map((tr) => ({ status: tr.status, error: tr.error, steps: tr.steps.map((s) => ({ title: s.title, kind: s.kind, idea: s.idea, statement: s.statement, practice: (s.practice || []).map((p) => ({ q: p.q, hint: p.hint, sol: p.sol })) })) }));
    rec.trimmed = true;
    return rec;
  }
  function renderStoreNote() {
    const VI = {
      "Saved to your Claude account, visible only to you.": "Đã lưu vào tài khoản Claude của bạn, chỉ bạn xem được.",
      "Saved in this browser only.": "Chỉ lưu trong trình duyệt này.",
      "History can't be saved in this view.": "Không lưu được lịch sử ở chế độ xem này.",
      "Your Claude account can't save here, so history is saved in this browser only.": "Tài khoản Claude không lưu được ở đây, nên lịch sử chỉ lưu trong trình duyệt này.",
      "Storage is full. Delete some old problems in History.": "Bộ nhớ đã đầy. Hãy xóa bớt bài cũ trong Lịch sử.",
      "This browser's storage is full. Delete some old problems in History.": "Bộ nhớ của trình duyệt đã đầy. Hãy xóa bớt bài cũ trong Lịch sử."
    };
    const t = el.lang && el.lang.value === "vi" && VI[Store.note] ? VI[Store.note] : Store.note;
    document.querySelectorAll(".store-note").forEach((n) => { n.textContent = t; });
  }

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
      return m;
    }
  };

  // ---------- interface language: menu, page heads and page intros follow "Explanations in" ----------
  const uiVi = () => !!(el.lang && el.lang.value === "vi");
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
    sort: "Sắp xếp", sortUsed: "Dùng nhiều nhất", sortRecent: "Gặp gần đây", sortWeak: "Cần luyện thêm"
  };
  function uiSet(node, attr, key) {
    // the English original is read from the page the first time and kept on the node
    const en = node.__en || (node.__en = {});
    if (!(attr in en)) en[attr] = attr === "text" ? node.textContent : node.getAttribute(attr);
    const v = uiVi() && UI_VI[key] ? UI_VI[key] : en[attr];
    if (attr === "text") node.textContent = v; else node.setAttribute(attr, v);
  }
  function applyUiLang() {
    document.documentElement.lang = uiVi() ? "vi" : "en";
    document.querySelectorAll("[data-i18n]").forEach((n) => uiSet(n, "text", n.dataset.i18n));
    document.querySelectorAll("[data-i18n-ph]").forEach((n) => uiSet(n, "placeholder", n.dataset.i18nPh));
    document.querySelectorAll("[data-i18n-aria]").forEach((n) => uiSet(n, "aria-label", n.dataset.i18nAria));
    renderStoreNote();
  }

