  // ---------- pages: Solve · History · Hub ----------
  const PAGES = ["solve", "history", "hub", "grading"];
  function showPage(name, fromHash) {
    if (!PAGES.includes(name)) name = "solve";
    PAGES.forEach((p) => {
      q("#page-" + p).hidden = p !== name;
      const b = q('[data-page="' + p + '"]');
      b.setAttribute("aria-current", p === name ? "page" : "false");
    });
    if (!fromHash) {
      const want = name === "solve" ? "" : "#" + name;
      if (location.hash !== want) { try { history.replaceState(null, "", want || location.pathname + location.search); } catch (e) { location.hash = want; } }
    }
    if (name === "history") renderHistory();
    if (name === "hub") renderHub();
    if (name === "grading") gwRender();
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.page)));
  window.addEventListener("hashchange", () => showPage((location.hash || "").slice(1) || "solve", true));

  // ---------- History page ----------
  const History = {
    list: [],
    upsert(sum) {
      this.list = [sum].concat(this.list.filter((p) => p.id !== sum.id));
      if (!el.pageHistory.hidden) renderHistory();
    }
  };
  function fmtDate(ts) {
    try { return new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  }
  function statusWord(st) { return st === "done" ? "Done" : st === "running" ? "Solving" : st === "queued" ? "Waiting" : st === "error" ? "Failed" : "Stopped"; }
  function renderHistory() {
    const term = Hub.norm(el.histSearch.value);
    const live = new Map(runs.filter((r) => !r.demo).map((r) => [r.id, r]));
    const items = History.list.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .filter((p) => !term || Hub.norm(p.title + " " + p.problem + " " + (p.mechanics || []).map((m) => m.name).join(" ")).includes(term));
    el.histList.innerHTML = "";
    el.histEmpty.hidden = !!items.length;
    el.histEmpty.textContent = History.list.length ? uiL("Không có bài nào khớp với từ khóa.", "No problems match your search.") : uiL("Chưa có bài nào. Các bài bạn giải sẽ hiện ở đây.", "No problems yet. Problems you solve appear here.");
    items.forEach((p) => {
      const r = live.get(p.id);
      const status = r ? r.status : p.status;
      const li = document.createElement("li");
      li.className = "hitem";
      li.innerHTML =
        '<div class="hhead"><span class="htitle md"></span><span class="badge"></span></div>' +
        '<div class="hmeta"></div><div class="md hprob"></div><div class="chips hmechs"></div>' +
        '<div class="linkrow"><button type="button" class="primary small" data-act="open">Open</button>' +
        '<button type="button" class="textbtn" data-act="again">Solve again</button>' +
        '<button type="button" class="textbtn danger" data-act="del">Delete</button></div>';
      setMD(li.querySelector(".htitle"), p.title || "Problem", true);
      const badge = li.querySelector(".badge");
      badge.textContent = statusWord(status);
      badge.className = "badge " + (status === "done" ? "ok" : status === "error" ? "bad" : "");
      li.querySelector(".hmeta").textContent = fmtDate(p.createdAt) + (p.total ? " · Quiz " + (p.answered ? p.correct + "/" + p.total : "not taken") : "") + (p.badge ? " · " + p.badge : "");
      setMD(li.querySelector(".hprob"), (p.problem || "").slice(0, 300));
      const chips = li.querySelector(".hmechs");
      (p.mechanics || []).forEach((m) => {
        const c = document.createElement("button");
        c.type = "button"; c.className = "chip";
        c.innerHTML = mdToHtml(m.name, true); typesetEl(c);
        c.addEventListener("click", () => { showPage("hub"); openMech(m.id); });
        chips.appendChild(c);
      });
      li.querySelector('[data-act="open"]').addEventListener("click", () => openHistory(p.id));
      li.querySelector('[data-act="again"]').addEventListener("click", () => solveAgain(p));
      const del = li.querySelector('[data-act="del"]');
      del.addEventListener("click", () => {
        if (!del.dataset.confirm) { del.dataset.confirm = "1"; del.textContent = "Press again to delete"; setTimeout(() => { if (del.isConnected) { delete del.dataset.confirm; del.textContent = "Delete"; } }, 4000); return; }
        deleteHistory(p.id);
      });
      el.histList.appendChild(li);
    });
  }
  async function openHistory(id) {
    let R = runs.find((r) => r.id === id);
    if (!R) {
      el.histStatus.textContent = "Opening…";
      const rec = await Store.getRun(id);
      el.histStatus.textContent = "";
      if (!rec) { el.histStatus.textContent = "That problem couldn't be loaded."; return; }
      R = fromRecord(rec);
      runs.push(R);
    }
    selectRun(R, "solution");
    showPage("solve");
  }
  function solveAgain(p) {
    (async () => {
      const rec = await Store.getRun(p.id);
      const ctx = rec && rec.ctx ? rec.ctx : { problem: p.problem, bg: p.bg };
      queueProblems([{ title: p.title, text: ctx.problem || p.problem, kind: ctx.kind || "" }], { bg: ctx.bg || "", stuck: ctx.stuck || "", lang: ctx.lang || LANGS[el.lang.value], fresh: true });
      showPage("solve");
    })();
  }
  function deleteHistory(id) {
    const R = runs.find((r) => r.id === id);
    if (R) {
      stopRun(R);
      runs.splice(runs.indexOf(R), 1);
      if (selRun === R) { const next = runs.find((r) => !r.demo) || demoRun; if (next) selectRun(next); }
      renderQueue();
    }
    History.list = History.list.filter((p) => p.id !== id);
    Store.deleteRun(id);
    renderHistory();
  }
  el.histSearch.addEventListener("input", () => renderHistory());

  // ---------- Hub page ----------
  let hubTimer = null, hubOpen = new Set();
  function renderHubSoon() { clearTimeout(hubTimer); hubTimer = setTimeout(() => { if (!el.pageHub.hidden) renderHub(); }, 300); }
  function mechScore(m) { const n = m.quiz.right + m.quiz.wrong; return n ? m.quiz.right / n : null; }
  function renderHub() {
    const term = Hub.norm(el.hubSearch.value);
    const sort = el.hubSort.value;
    let items = [...Hub.mechs.values()].filter((m) => !term || Hub.norm(m.name + " " + m.summary + " " + m.statement).includes(term));
    const nowTs = Date.now();
    const by = {
      review: (a, b) => {
        const L = typeof Learner !== "undefined" ? Learner : null;
        const da = L && L.isDue(a.id, nowTs) ? 0 : 1;
        const db = L && L.isDue(b.id, nowTs) ? 0 : 1;
        if (da !== db) return da - db;
        const ma = L ? (L.masteryOf(a.id) ?? (mechScore(a) ?? 0.5)) : (mechScore(a) ?? 0.5);
        const mb = L ? (L.masteryOf(b.id) ?? (mechScore(b) ?? 0.5)) : (mechScore(b) ?? 0.5);
        return ma - mb || b.quiz.wrong - a.quiz.wrong;
      },
      used: (a, b) => b.uses.length - a.uses.length || b.lastSeen - a.lastSeen,
      recent: (a, b) => b.lastSeen - a.lastSeen,
      weak: (a, b) => ((mechScore(a) ?? 2) - (mechScore(b) ?? 2)) || b.quiz.wrong - a.quiz.wrong,
      az: (a, b) => Hub.norm(a.name).localeCompare(Hub.norm(b.name))
    };
    items.sort(by[sort] || by.used);
    el.hubList.innerHTML = "";
    el.hubEmpty.hidden = !!items.length;
    el.hubEmpty.textContent = Hub.mechs.size ? uiL("Không có định lý, kỹ thuật nào khớp với từ khóa.", "No mechanics match your search.") : uiL("Chưa có gì. Mọi định lý và kỹ thuật các bài của bạn dùng sẽ được gom về đây.", "No mechanics yet. Every theorem and technique your problems use will be collected here.");
    el.hubCount.textContent = Hub.mechs.size ? Hub.mechs.size + uiL(" mục", Hub.mechs.size === 1 ? " mechanic" : " mechanics") : "";
    items.forEach((m) => el.hubList.appendChild(mechCard(m)));
    try { if (typeof FixLoop !== "undefined") FixLoop.renderHubSection(); } catch (e) {}
    try { if (typeof Placement !== "undefined" && Placement) Placement.renderHubSection(); } catch (e) {}
    try { if (typeof Homework !== "undefined" && Homework) Homework.renderHubSection(); } catch (e) {}
    try { if (typeof Lessons !== "undefined" && Lessons) Lessons.renderHubSection(); } catch (e) {}
    try { if (typeof Mistakes !== "undefined" && Mistakes) Mistakes.renderHubSection(); } catch (e) {}
  }
  function mechCard(m) {
    const li = document.createElement("li");
    li.className = "mech";
    li.id = "mech-" + m.id;
    const n = m.quiz.right + m.quiz.wrong;
    const open = hubOpen.has(m.id);
    const L = typeof Learner !== "undefined" ? Learner : null;
    const lState = L ? L.mechs.get(m.id) : null;
    const mastery = lState ? lState.mastery : mechScore(m);
    const due = !!(L && L.isDue(m.id));
    li.innerHTML =
      '<button type="button" class="mhead" aria-expanded="' + open + '"><span class="mname md"></span><span class="mstats"></span></button>' +
      '<div class="mbar-row" hidden><span class="mbar" aria-hidden="true"><span class="mbar-fill"></span></span><span class="mbar-pct"></span><span class="badge fixed mdue" hidden></span></div>' +
      '<div class="md msum"></div>' +
      '<div class="mbody"' + (open ? "" : " hidden") + '>' +
        '<div class="statement md mstate"></div>' +
        '<div class="block mchainbox"><div class="label">How it is built</div><ol class="mchain"></ol></div>' +
        '<div class="block"><div class="label">Used in</div><ul class="muses"></ul></div>' +
        '<div class="practice"><div class="label">Practice</div><ol class="plist"></ol>' +
          '<div class="linkrow"><button type="button" class="primary small" data-act="gen">Practice this ×2</button><span class="footnote gen-status" aria-live="polite"></span></div>' +
        '</div>' +
      '</div>';
    setMD(li.querySelector(".mname"), m.name, true);
    const pct = mechScore(m);
    li.querySelector(".mstats").textContent =
      m.uses.length + (m.uses.length === 1 ? " problem" : " problems") +
      " · quiz " + (n ? m.quiz.right + "/" + n : "—") +
      " · practised " + m.practiced;
    if (mastery !== null) {
      const mp = Math.round(mastery * 100);
      const row = li.querySelector(".mbar-row");
      row.hidden = false;
      const fill = row.querySelector(".mbar-fill");
      fill.style.width = mp + "%";
      fill.classList.add(mp >= 75 ? "good" : mp < 60 ? "low" : "mid");
      row.querySelector(".mbar-pct").textContent = uiL("Mức nắm vững: ", "Mastery: ") + mp + "%";
      if (due) {
        const db = row.querySelector(".mdue");
        db.hidden = false;
        db.textContent = uiL("ôn lại hôm nay", "due today");
      }
    }
    if ((mastery !== null && mastery < 0.6) || (pct !== null && pct < 0.6)) li.classList.add("weak");
    setMD(li.querySelector(".msum"), m.summary || "");
    li.querySelector(".msum").hidden = !m.summary;
    const head = li.querySelector(".mhead");
    const body = li.querySelector(".mbody");
    const fill = () => {
      if (body.dataset.ready) return;
      body.dataset.ready = "1";
      setMD(li.querySelector(".mstate"), m.statement || "_No statement saved._");
      const ch = li.querySelector(".mchain");
      (m.chain || []).forEach((c, i) => {
        const x = document.createElement("li");
        x.innerHTML = '<span class="n">' + (i === m.chain.length - 1 ? "★" : letter(i)) + '</span><span class="md"></span>';
        setMD(x.querySelector(".md"), c, true);
        ch.appendChild(x);
      });
      li.querySelector(".mchainbox").hidden = !(m.chain || []).length;
      const uses = li.querySelector(".muses");
      m.uses.forEach((u) => {
        const x = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button"; b.className = "textbtn";
        b.innerHTML = mdToHtml(u.title || "Problem", true); typesetEl(b);
        b.addEventListener("click", () => openHistory(u.pid));
        const d = document.createElement("span"); d.className = "footnote"; d.textContent = " · " + fmtDate(u.at);
        x.append(b, d);
        uses.appendChild(x);
      });
      const pl = li.querySelector(".plist");
      (m.extra || []).forEach((p, i) => pl.appendChild(practiceItem(p, i)));
    };
    if (open) fill();
    head.addEventListener("click", () => {
      const now = body.hidden;
      body.hidden = !now;
      head.setAttribute("aria-expanded", String(now));
      if (now) { hubOpen.add(m.id); fill(); } else hubOpen.delete(m.id);
    });
    const gen = li.querySelector('[data-act="gen"]');
    if (!sample) gen.hidden = true;
    gen.addEventListener("click", () => hubPractice(m, li.querySelector(".plist"), gen, li.querySelector(".gen-status")));
    return li;
  }
  function openMech(id) {
    hubOpen.add(id);
    renderHub();
    const node = document.getElementById("mech-" + id);
    if (node) node.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }
  async function hubPractice(m, list, btn, statusEl) {
    if (!sample) return;
    btn.disabled = true; statusEl.textContent = "Writing 2 problems…";
    try {
      const { text } = await sample(hubPracticePrompt(m, el.background.value.trim(), LANGS[el.lang.value] || "English"), lightOpts({ effort: "medium", cache: false }));
      const items = parsePractices(text).slice(0, 2);
      if (!items.length) { statusEl.textContent = "That didn't come back in the right format. Try again."; return; }
      const start = (m.extra || []).length;
      Hub.recordPractice(m.name, "", items, null);
      items.forEach((p, i) => list.appendChild(practiceItem(p, start + i)));
      statusEl.textContent = "";
    } catch (e) {
      statusEl.textContent = errorCopy(e).replace(" What finished is kept; press Build my path to try again.", " Try again.");
    } finally { btn.disabled = false; }
  }
  el.hubSearch.addEventListener("input", () => renderHub());
  el.hubSort.addEventListener("change", () => renderHub());

