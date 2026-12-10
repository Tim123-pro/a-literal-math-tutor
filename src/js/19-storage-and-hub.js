  // ---------- storage: the viewer's own private space, or this browser as a fallback ----------
  const Store = {
    mode: "none",       // "db" | "local" | "none"
    db: null, lib: null, note: "", uid: null, moved: null,
    chains: new Map(),
    async init() {
      let db = null, user = null, uid = null, canWrite = null;
      const hasClaude = !!(window.claude && window.claude.use);
      try { db = hasClaude ? await window.claude.use("db") : null; } catch (e) { db = null; }
      try { user = hasClaude ? await window.claude.use("user") : null; } catch (e) { user = null; }
      try { uid = user && user.id ? await user.id() : null; } catch (e) { uid = null; }
      try { canWrite = user && user.can ? await user.can("data.write") : null; } catch (e) { canWrite = null; }
      if (db && uid && canWrite !== false) {
        this.mode = "db"; this.db = db; this.uid = uid;
        this.lib = db.doc("data/users/" + uid + "/lib");
        this.note = "Saved to your Claude account, visible only to you.";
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
      // a refused record (too large, or the account is full) is reported; saving carries on for everything else
      if (e && e.code === "quota_exceeded") this.warn(STORE_FULL_ACCOUNT);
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
      "Saved in this browser only.": "Chỉ lưu trong trình duyệt này.",
      "History can't be saved in this view.": "Không lưu được lịch sử ở chế độ xem này.",
      "Your Claude account can't save here, so history is saved in this browser only.": "Tài khoản Claude không lưu được ở đây, nên lịch sử chỉ lưu trong trình duyệt này.",
      [STORE_FULL_BROWSER]: "Bộ nhớ của trình duyệt đã đầy. Hãy xóa bớt bài cũ trong Lịch sử hoặc bài kiểm tra cũ trong Chấm bài (sao lưu trước).",
      [STORE_FULL_ACCOUNT]: "Chỗ lưu của ứng dụng trong tài khoản đã đầy. Hãy xóa bớt bài cũ trong Lịch sử hoặc bài kiểm tra cũ trong Chấm bài.",
      [STORE_TOO_LARGE]: "Có một mục quá lớn nên không lưu được. Mọi thứ khác vẫn được lưu."
    };
    return el.lang && el.lang.value === "vi" && VI[msg] ? VI[msg] : msg;
  }
  function renderStoreNote() {
    let t = storeText(Store.note);
    const m = Store.moved;
    if (m && Store.mode === "db") {
      const vi = el.lang && el.lang.value === "vi";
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
    sort: "Sắp xếp", sortUsed: "Dùng nhiều nhất", sortRecent: "Gặp gần đây", sortWeak: "Cần luyện thêm",
    bgLabel: "Những gì bạn đã học",
    modeLegend: "Mức độ suy nghĩ",
    modeFast: "⚡ Nhanh", modeFastNote: "Bài tính toán, đại số trong khoảng 20 giây. Máy kiểm tra đáp án.",
    modeNormal: "⚖️ Bình thường", modeNormalNote: "Lời giải đầy đủ, kiểm từng bước. Mất vài phút.",
    modeDeep: "🧠 Suy nghĩ sâu", modeDeepNote: "Lời giải ngắn gọn, hay nhất, 5 người kiểm duyệt. Chậm hơn và dùng nhiều lượt Claude hơn hẳn.",
    modeGeoHint: "Bài hình học thường giải tốt hơn ở chế độ Bình thường.",
    presentLabel: "Cách trình bày lời giải", presentKey: "Đáp án thi vào lớp 10", presentDetail: "Giải thích chi tiết",
    checkTitle: "Kiểm chứng", checkIssues: "Lỗi người kiểm tra tìm thấy", checkDone: "Những gì đã được kiểm tra", checkTools: "Phép thử bằng số chạy trong trình duyệt", checkSources: "Nguồn trên web",
    matsAdd: "Thêm tài liệu của bạn",
    matsHint: "Sách giáo khoa, đề cương hay vở ghi (PDF, Word, ảnh, văn bản). Bài sẽ được giải bằng chính những gì tài liệu dạy. PDF đánh máy và tệp Word được đọc miễn phí; ảnh và trang quét do Claude đọc."
  };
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
  function presentHint() {
    const h = q("#presentHint"), sel = el.presentSel;
    if (!h || !sel) return;
    h.textContent = sel.value === "key"
      ? uiL("Viết như đáp án chính thức của PTNK và Sở GD-ĐT TP.HCM: một lời giải, từng dòng có lí do, kiến thức lớp 9 (không đạo hàm) trừ khi “Những gì bạn đã học” nói khác. Máy kiểm tra những gì được ghi ở mục Kiểm chứng.", "Written like the official PTNK and Sở GD-ĐT TP.HCM answer keys: one solution, line by line with reasons, grade-9 mathematics (no derivatives) unless “What you already know” says otherwise. What the engines checked is under “How this was checked”.")
      : uiL("Từng bước có giải thích, gọi tên định lí và kĩ thuật được dùng. Máy kiểm tra những gì được ghi ở mục Kiểm chứng.", "Step by step with explanations, naming each theorem and technique used. What the engines checked is under “How this was checked”.");
  }
  function syncPresent() {
    if (!el.presentSel) return;
    el.presentSel.value = presentChoice() || (uiVi() ? "key" : "detail");
    presentHint();
  }
  function applyUiLang() {
    document.documentElement.lang = uiVi() ? "vi" : "en";
    syncPresent();
    document.querySelectorAll("[data-i18n]").forEach((n) => uiSet(n, "text", n.dataset.i18n));
    document.querySelectorAll("[data-i18n-ph]").forEach((n) => uiSet(n, "placeholder", n.dataset.i18nPh));
    document.querySelectorAll("[data-i18n-aria]").forEach((n) => uiSet(n, "aria-label", n.dataset.i18nAria));
    renderStoreNote();
  }

