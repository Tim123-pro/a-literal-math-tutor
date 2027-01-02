  // ---------- image input ----------
  function setImage(file) {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageFile = file || null;
    if (imageFile) {
      imageUrl = URL.createObjectURL(imageFile);
      el.thumbImg.src = imageUrl;
      el.thumb.hidden = false;
    } else {
      imageUrl = null; el.thumb.hidden = true; el.photo.value = "";
    }
  }
  el.photo.addEventListener("change", () => setImage(el.photo.files && el.photo.files[0]));
  el.photoBtn.addEventListener("click", () => el.photo.click());

  // ---------- folded form options ----------
  function toggleSection(btn, section, openLabel, closedLabel) {
    const open = section.hidden;
    section.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (openLabel) btn.textContent = open ? openLabel : closedLabel;
    return open;
  }
  el.stuckToggle.addEventListener("click", () => {
    if (toggleSection(el.stuckToggle, el.stuckField, "− Not stuck on a specific part", "+ I'm stuck on a specific part")) el.stuck.focus();
  });
  el.settingsToggle.addEventListener("click", () => toggleSection(el.settingsToggle, el.settings, uiL("Ẩn cài đặt", "Hide settings"), uiL("Cài đặt", "Settings")));
  el.toPath.addEventListener("click", () => { selectTab("path"); showNode(view.pos); scrollToTabs(); });

  // ---------- model picker ----------
  let userPickedModel = false;
  function modelDisplayName(m) {
    if (!m) return "";
    return uiVi() && m.nameVi ? m.nameVi : m.name;
  }
  function modelDisplayNote(m) {
    if (!m) return "";
    return uiVi() && (m.noteVi || MODEL_NOTE_VI[m.id]) ? (m.noteVi || MODEL_NOTE_VI[m.id]) : m.note;
  }
  //<gemini> the Gemini model menu: older models under a divider; a model this key can't use today stays listed, greyed
  function modelLockLabel(m) {
    return m.locked === "free" ? uiL(" (cần key trả phí)", " (needs a paid key)") : m.locked === "day" ? uiL(" (hết lượt hôm nay)", " (used up for today)") : "";
  }
  function dressModelMenu() {
    const label = uiL("Mô hình đời trước", "Older models");
    let group = el.modelSel.querySelector("optgroup");
    Array.from(el.modelSel.options).forEach((o) => {
      const m = MODELS.find((x) => x.id === o.value);
      if (!m) return;
      o.textContent = modelDisplayName(m) + modelLockLabel(m);
      o.style.color = m.locked ? "var(--muted)" : "";
      if (m.older && o.parentNode === el.modelSel) {
        if (!group) { group = document.createElement("optgroup"); el.modelSel.appendChild(group); }
        group.appendChild(o);
      }
    });
    if (group) group.label = label;
    el.modelSel.value = MODEL;
  }
  // A saved choice that Google has retired: go back to "Strongest available" and say so once.
  function dropRetiredModel() {
    let saved = null;
    try { saved = localStorage.getItem("mpt-model"); } catch (e) {}
    if (!saved || MODELS.some((m) => m.id === saved)) return;
    if (!Platform.modelsChecked && !(Platform.retired && Platform.retired[saved])) return;   // the list isn't Google's own yet
    MODEL = MODELS[0].id;
    try { localStorage.setItem("mpt-model", MODEL); } catch (e) {}
    showModelNotice({ vi: "Mô hình bạn đã chọn không còn dùng được, nên ứng dụng chuyển sang “" + (MODELS[0].nameVi || MODELS[0].name) + "”. Bạn có thể chọn lại trong Cài đặt.",
      en: "The model you had picked isn't available any more, so the app switched to “" + MODELS[0].name + "”. You can pick another in Settings." });
  }
  function showModelNotice(n) {
    const box = q("#storeAlert");
    if (!box) return;
    box.dataset.msg = uiL(n.vi, n.en);
    box.querySelector("span").textContent = box.dataset.msg;
    // news, not an alarm: the page's own colours unless nothing could answer
    if (n.why !== "stop") Object.assign(box.style, { background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line)" }); else box.removeAttribute("style");
    box.hidden = false;
  }
  if (Platform.onModelsChange) Platform.onModelsChange(() => { dropRetiredModel(); fillModels(false); });
  if (Platform.onModelNotice) Platform.onModelNotice(showModelNotice);
  //</gemini>
  function renderModelChoice() {
    const m = modelInfo();
    el.modelSel.value = m.id;
    Array.from(el.modelSel.options).forEach((o) => {
      const mm = MODELS.find((x) => x.id === o.value);
      if (mm) o.textContent = modelDisplayName(mm);
    });
    el.modelHint.textContent = modelDisplayNote(m);
    el.modelLink.textContent = "Model: " + modelDisplayName(m).replace(/^Claude /, "") + (el.useWeb.checked ? "" : " · no web") + " · change";
    //<gemini>
    dressModelMenu();
    //</gemini>
  }
  function fillModels(allowInherit) {
    if (!userPickedModel) {
      try {
        const saved = localStorage.getItem("mpt-model");
        if (saved && MODELS.some((m) => m.id === saved && (m.id !== "inherit" || allowInherit))) MODEL = saved;
      } catch (e) {}
    }
    el.modelSel.innerHTML = "";
    MODELS.filter((m) => m.id !== "inherit" || allowInherit).forEach((m) => {
      const o = document.createElement("option");
      o.value = m.id; o.textContent = modelDisplayName(m);
      el.modelSel.appendChild(o);
    });
    if (!allowInherit && MODEL === "inherit") MODEL = MODELS[0].id;
    if (!MODELS.some((m) => m.id === MODEL)) MODEL = MODELS[0].id;
    renderModelChoice();
  }
  try { const saved = localStorage.getItem("mpt-model"); if (saved && MODELS.some((m) => m.id === saved)) MODEL = saved; } catch (e) {}
  fillModels(false);
  el.modelSel.addEventListener("change", () => {
    userPickedModel = true;
    MODEL = el.modelSel.value;
    try { localStorage.setItem("mpt-model", MODEL); } catch (e) {}
    renderModelChoice();
  });
  el.modelLink.addEventListener("click", () => {
    if (el.settings.hidden) toggleSection(el.settingsToggle, el.settings, uiL("Ẩn cài đặt", "Hide settings"), uiL("Cài đặt", "Settings"));
    el.modelSel.focus();
  });
  el.removePhoto.addEventListener("click", () => setImage(null));
  el.problem.addEventListener("paste", (e) => {
    if (!canImages || !e.clipboardData) return;
    for (const item of e.clipboardData.items) {
      if (item.type && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) { e.preventDefault(); setImage(f); setStatus("Photo attached from the clipboard."); }
        break;
      }
    }
  });

  // ---------- misc wiring ----------
  q("#bgChips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    const v = el.background.value.trim();
    el.background.value = v ? v + (/[.;,]$/.test(v) ? " " : "; ") + b.textContent : b.textContent;
    el.background.focus();
  });
  try {
    const saved = localStorage.getItem("mpt-lang");
    el.lang.value = saved && LANGS[saved] ? saved : ((navigator.language || "").toLowerCase().startsWith("vi") ? "vi" : "en");
  } catch (e) {}
  // Interface language and theme (top bar, every page). Choosing the interface language also sets the
  // explanations' language; "Explanations in" (Settings) can still choose another one afterwards.
  const uiLangSel = q("#uiLang"), themeSel = q("#themeSel");
  try { const s = localStorage.getItem("mpt-ui-lang"); uiLangSel.value = s === "vi" || s === "en" ? s : (el.lang.value === "vi" ? "vi" : "en"); } catch (e) { uiLangSel.value = el.lang.value === "vi" ? "vi" : "en"; }
  try { const t = localStorage.getItem("mpt-theme"); themeSel.value = t === "light" || t === "dark" ? t : "system"; } catch (e) {}
  function relang() {
    applyUiLang();
    if (!el.pageHistory.hidden) renderHistory();
    if (!el.pageHub.hidden) renderHub();
    if (!q("#page-grading").hidden) gwRender();
  }
  applyUiLang();
  el.lang.addEventListener("change", () => {
    try { localStorage.setItem("mpt-lang", el.lang.value); } catch (e) {}
    let own = null; try { own = localStorage.getItem("mpt-ui-lang"); } catch (e) {}
    if (!own) uiLangSel.value = el.lang.value === "vi" ? "vi" : "en";   // no interface choice yet: follow, as before
    relang();
  });
  uiLangSel.addEventListener("change", () => {
    el.lang.value = uiLangSel.value;
    try { localStorage.setItem("mpt-ui-lang", uiLangSel.value); localStorage.setItem("mpt-lang", uiLangSel.value); } catch (e) {}
    relang();
  });
  themeSel.addEventListener("change", () => {
    const t = themeSel.value;
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    try { if (t === "system") localStorage.removeItem("mpt-theme"); else localStorage.setItem("mpt-theme", t); } catch (e) {}
  });
  // Web search and Save usage are remembered on this device.
  [["useWeb", "mpt-use-web"], ["saveUsage", "mpt-save-usage"], ["autoPath", "mpt-auto-path"], ["altSolution", "mpt-alt-solution"], ["examStyle", "mpt-exam-style"], ["examPoints", "mpt-exam-points-2"], ["pureGeo", "mpt-pure-geo"], ["useRoutine", "mpt-use-routine"]].forEach(([k, key]) => {
    try { const v = localStorage.getItem(key); if (v === "1" || v === "0") el[k].checked = v === "1"; } catch (e) {}
    el[k].addEventListener("change", () => { try { localStorage.setItem(key, el[k].checked ? "1" : "0"); } catch (e) {} });
  });
  // "Cách trình bày lời giải": an explicit choice is remembered; until then it follows the interface language
  el.presentSel.addEventListener("change", () => { try { localStorage.setItem("mpt-present", el.presentSel.value); } catch (e) {} });
  // The solve mode (Fast · Normal · Deep thinking) is remembered too. The old Quick mode checkbox became Fast.
  (function () {
    let m = null;
    try { m = localStorage.getItem("mpt-solve-mode"); if (!m && localStorage.getItem("mpt-quick") === "1") m = "fast"; } catch (e) {}
    setSolveMode(m === "fast" || m === "deep" ? m : "normal");
    el.modeSel.addEventListener("change", () => { try { localStorage.setItem("mpt-solve-mode", solveMode()); } catch (e) {} modeHints(); fastWarm(); });
    el.problem.addEventListener("input", () => { modeHints(); fastWarm(); });
    modeHints();
  })();
  el.selfTestBtn.addEventListener("click", runSelfTest);
  el.attemptBtn.addEventListener("click", () => { if (selRun) checkAttempt(selRun); });
  el.attemptText.addEventListener("input", () => { if (selRun) { coachOf(selRun).text = el.attemptText.value; saveRunSoon(selRun); } });
  q("#gradeFiles").addEventListener("change", async () => {
    const R = selRun; if (!R) return;
    const list = [...(q("#gradeFiles").files || [])];
    q("#gradeFiles").value = "";
    if (!list.length) return;
    const G = gradeOf(R);
    G.error = ""; q("#gradeFilesName").textContent = isVi(R) ? "Đang chuẩn bị trang…" : "Preparing pages…";
    const pages = [];
    try {
      for (const f of list) {
        if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) pages.push(...(await pdfPages(f, 10)));
        else pages.push(await shrinkImage(f, 1800));
        if (pages.length >= 10) break;
      }
    } catch (e) { G.error = (isVi(R) ? "Không mở được tệp: " : "Couldn't open the file: ") + (e.message || e); }
    gradeFiles.set(R, pages.slice(0, 10));
    renderGrade(R);
    if (pages.length && !G.error) gradeRead(R);
  });
  q("#gradeReadBtn").addEventListener("click", () => { if (selRun) gradeRead(selRun); });
  q("#practiceBtn").addEventListener("click", () => { if (selRun) buildPractice(selRun); });
  q("#gradeRunBtn").addEventListener("click", () => { if (selRun) gradeRun(selRun); });
  q("#gradeText").addEventListener("input", () => { if (selRun) { gradeOf(selRun).transcript = q("#gradeText").value; saveRunSoon(selRun); } });
  q("#gradeMax").addEventListener("change", () => { if (selRun) { const v = Number(String(q("#gradeMax").value).replace(",", ".")); if (v > 0) gradeOf(selRun).max = v; saveRunSoon(selRun); } });
  el.attemptPhoto.addEventListener("change", () => {
    attemptImage = el.attemptPhoto.files && el.attemptPhoto.files[0] || null;
    el.attemptPhotoName.textContent = attemptImage ? attemptImage.name : "";
  });
  el.studyMode.addEventListener("change", () => { if (selRun) { coachOf(selRun).study = el.studyMode.checked; saveRunSoon(selRun); applyStudyVeil(selRun); } });
  el.useWeb.addEventListener("change", renderModelChoice);
  try { renderModelChoice(); } catch (e) {}
  el.pdfBtn.addEventListener("click", () => { if (selRun) downloadPdf(selRun); });
  if (q("#lessonFromSolBtn")) q("#lessonFromSolBtn").addEventListener("click", () => { if (typeof Lessons !== "undefined") Lessons.openPicker(selRun); });
  if (q("#hubNewLessonBtn")) q("#hubNewLessonBtn").addEventListener("click", () => { if (typeof Lessons !== "undefined" && Lessons) { Lessons.pickerOpen = !Lessons.pickerOpen; Lessons.renderHubSection(); } });
  if (q("#hwBuildBtn")) q("#hwBuildBtn").addEventListener("click", () => {
    if (typeof Homework !== "undefined" && Homework) {
      Homework.minutes = Number(q("#hwMinutes") && q("#hwMinutes").value) || 20;
      Homework.dueDate = (q("#hwDueDate") && q("#hwDueDate").value) || Homework._defaultDue();
      Homework.buildToday();
    }
  });
  if (q("#hwMinutes")) q("#hwMinutes").addEventListener("change", () => { if (typeof Homework !== "undefined" && Homework) Homework.minutes = Number(q("#hwMinutes").value) || 20; });
  if (q("#hwDueDate")) q("#hwDueDate").addEventListener("change", () => { if (typeof Homework !== "undefined" && Homework) Homework.dueDate = q("#hwDueDate").value; });
  if (typeof Platform !== "undefined" && Platform && typeof Platform.exportBackup === "function" && q("#deviceBackupBar")) {
    q("#deviceBackupBar").hidden = false;
    let pendingRestore = null;
    let lastStorageStat = null;
    const fmtBytes = (b) => {
      if (b == null || !isFinite(b)) return "?";
      if (b < 1024) return b + " B";
      if (b < 1048576) return (b / 1024).toFixed(1) + " KB";
      if (b < 1073741824) return (b / 1048576).toFixed(1) + " MB";
      return (b / 1073741824).toFixed(2) + " GB";
    };
    const fmtBackupDate = (iso) => {
      if (!iso) return uiL("không rõ ngày", "unknown date");
      try {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return String(iso);
        return d.toLocaleString(uiVi() ? "vi-VN" : "en-US", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      } catch (e) { return String(iso); }
    };
    const renderRestoreConfirm = () => {
      const box = q("#deviceRestoreConfirm"), pr = q("#deviceRestorePrompt");
      if (!box) return;
      if (!pendingRestore) { box.hidden = true; return; }
      const { info } = pendingRestore;
      const dt = fmtBackupDate(info.exportedAt);
      if (pr) {
        pr.textContent = uiVi()
          ? "Bản sao lưu ngày " + dt + ": Khôi phục sẽ ghi đè " + info.overwriteCount + " mục trùng tên, thêm " + info.newCount + " mục mới. Tiếp tục?"
          : "Backup from " + dt + ": Restore will overwrite " + info.overwriteCount + " existing record(s) and add " + info.newCount + " new record(s). Continue?";
      }
      box.hidden = false;
    };
    const renderStorageMeter = (st) => {
      lastStorageStat = st || lastStorageStat;
      const row = q("#deviceStorageMeter"), fill = q("#deviceStorageFill"), txt = q("#deviceStorageText");
      const badge = q("#devicePersistBadge"), warn = q("#deviceStorageWarn");
      if (!row || !lastStorageStat) return;
      const s = lastStorageStat;
      if (s.usage != null && s.quota != null) {
        row.hidden = false;
        const pct = s.pct != null ? s.pct : 0;
        if (fill) {
          fill.style.width = Math.min(100, Math.max(pct > 0 ? 2 : 0, pct)) + "%";
          fill.className = "mbar-fill " + (s.highUsage ? "low" : pct >= 50 ? "mid" : "good");
        }
        if (txt) {
          txt.textContent = uiVi()
            ? "Dung lượng đã dùng: " + fmtBytes(s.usage) + " / " + fmtBytes(s.quota) + " (" + pct + "%)"
            : "Storage used: " + fmtBytes(s.usage) + " / " + fmtBytes(s.quota) + " (" + pct + "%)";
        }
      } else if (s.persisted != null) {
        row.hidden = false;
        if (txt) txt.textContent = uiVi() ? "Bộ nhớ trên thiết bị" : "Device storage";
      }
      if (badge) {
        if (s.persisted === true) {
          badge.hidden = false;
          badge.className = "badge ok";
          badge.textContent = uiVi() ? "Lưu bền vững: đã cấp" : "Persistent storage: granted";
        } else if (s.persisted === false) {
          badge.hidden = false;
          badge.className = "badge fixed";
          badge.textContent = uiVi() ? "Lưu bền vững: chưa cấp" : "Persistent storage: not granted";
        } else {
          badge.hidden = true;
        }
      }
      if (warn) {
        if (s.highUsage) {
          warn.hidden = false;
          warn.textContent = uiVi()
            ? "Cảnh báo: bộ nhớ đã dùng trên 80%. Nên sao lưu và xóa bớt bài cũ để tránh mất dữ liệu."
            : "Warning: storage usage is above 80%. Back up your data and delete old items to avoid data loss.";
        } else {
          warn.hidden = true;
          warn.textContent = "";
        }
      }
    };
    const refreshStorageMeter = async (requestPersist) => {
      if (typeof Platform.storageStatus !== "function") return;
      try { renderStorageMeter(await Platform.storageStatus({ requestPersist: !!requestPersist })); } catch (e) {}
    };
    const refreshBackupReminder = () => {
      const box = q("#deviceBackupReminder"), txt = q("#deviceBackupRemText");
      if (!box || typeof Platform.backupReminderStatus !== "function") return;
      const r = Platform.backupReminderStatus();
      if (!r || !r.needed) { box.hidden = true; return; }
      const detail = r.overdueWrites
        ? uiL(r.writesSinceBackup + " mục mới chưa sao lưu", r.writesSinceBackup + " new record(s) since last backup")
        : uiL(r.daysSince + " ngày chưa sao lưu", r.daysSince + " day(s) without a backup");
      if (txt) txt.textContent = uiL("Nên sao lưu dữ liệu (" + detail + ")", "Time to back up your data (" + detail + ")");
      box.hidden = false;
    };
    const syncBackupLabels = () => {
      const vi = uiVi();
      if (q("#deviceBackupBtn")) q("#deviceBackupBtn").textContent = vi ? "Sao lưu toàn bộ (JSON)" : "Backup all (JSON)";
      if (q("#deviceRestoreLbl")) q("#deviceRestoreLbl").textContent = vi ? "Khôi phục (JSON)…" : "Restore (JSON)…";
      if (q("#deviceBackupRemBtn")) q("#deviceBackupRemBtn").textContent = vi ? "Sao lưu ngay" : "Backup now";
      if (q("#deviceRestoreOverwrite")) q("#deviceRestoreOverwrite").textContent = vi ? "Ghi đè & khôi phục" : "Overwrite & restore";
      if (q("#deviceRestoreAddOnly")) q("#deviceRestoreAddOnly").textContent = vi ? "Chỉ thêm mục mới" : "Add only new";
      if (q("#deviceRestoreCancel")) q("#deviceRestoreCancel").textContent = vi ? "Hủy" : "Cancel";
      renderRestoreConfirm();
      renderStorageMeter();
      refreshBackupReminder();
    };
    syncBackupLabels();
    if (el.lang) el.lang.addEventListener("change", syncBackupLabels);
    if (typeof Platform.onStorageChange === "function") {
      Platform.onStorageChange(() => { refreshBackupReminder(); refreshStorageMeter(false); });
    }
    if (q("#settingsToggle")) q("#settingsToggle").addEventListener("click", () => { refreshStorageMeter(false); refreshBackupReminder(); });
    refreshStorageMeter(true);
    refreshBackupReminder();
    const runExportBackup = async () => {
      const st = q("#deviceBackupStatus");
      try {
        const data = await Platform.exportBackup();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
        const fname = "math-path-tutor-backup-" + new Date().toISOString().slice(0, 10) + ".json";
        if (Platform.download) await Platform.download.save({ filename: fname, data: blob });
        window.__lastDeviceBackup = { name: fname, count: Object.keys(data.entries || {}).length };
        if (st) st.textContent = uiL("Đã sao lưu " + Object.keys(data.entries || {}).length + " mục.", "Backed up " + Object.keys(data.entries || {}).length + " record(s).");
        refreshBackupReminder();
      } catch (e) {
        if (st) st.textContent = uiL("Không sao lưu được: ", "Backup failed: ") + (e.message || e);
      }
    };
    q("#deviceBackupBtn").addEventListener("click", runExportBackup);
    if (q("#deviceBackupRemBtn")) q("#deviceBackupRemBtn").addEventListener("click", runExportBackup);
    const applyPendingRestore = async (mode) => {
      const st = q("#deviceBackupStatus");
      if (!pendingRestore) return;
      const { bundle } = pendingRestore;
      pendingRestore = null;
      renderRestoreConfirm();
      try {
        const res = await Platform.importBackup(bundle, { mode });
        const n = typeof res === "number" ? res : (res && res.count) || 0;
        if (mode === "add_only" && res && typeof res === "object") {
          if (st) st.textContent = uiL("Đã thêm " + res.added + " mục mới (giữ nguyên " + res.skippedExisting + " mục đã có). Đang tải lại…", "Added " + res.added + " new record(s) (kept " + res.skippedExisting + " existing). Reloading…");
        } else if (res && typeof res === "object") {
          if (st) st.textContent = uiL("Đã khôi phục " + n + " mục (ghi đè " + res.overwritten + ", thêm mới " + res.added + "). Đang tải lại…", "Restored " + n + " record(s) (overwrote " + res.overwritten + ", added " + res.added + "). Reloading…");
        } else {
          if (st) st.textContent = uiL("Đã khôi phục " + n + " mục. Đang tải lại…", "Restored " + n + " record(s). Reloading…");
        }
        await loadSaved();
        refreshStorageMeter(false);
        refreshBackupReminder();
      } catch (e) {
        if (e && e.code === "quota_exceeded") {
          Store.warn(STORE_FULL_BROWSER);
          if (st) st.textContent = storeText(STORE_FULL_BROWSER);
        } else {
          if (st) st.textContent = uiL("Không khôi phục được: ", "Restore failed: ") + (e.message || e);
        }
      }
    };
    if (q("#deviceRestoreOverwrite")) q("#deviceRestoreOverwrite").addEventListener("click", () => applyPendingRestore("overwrite"));
    if (q("#deviceRestoreAddOnly")) q("#deviceRestoreAddOnly").addEventListener("click", () => applyPendingRestore("add_only"));
    if (q("#deviceRestoreCancel")) q("#deviceRestoreCancel").addEventListener("click", () => {
      pendingRestore = null;
      renderRestoreConfirm();
      const st = q("#deviceBackupStatus");
      if (st) st.textContent = uiL("Đã hủy khôi phục.", "Restore cancelled.");
    });
    q("#deviceRestoreFile").addEventListener("change", async () => {
      const inp = q("#deviceRestoreFile"), st = q("#deviceBackupStatus");
      const file = inp.files && inp.files[0]; inp.value = "";
      if (!file) return;
      try {
        const bundle = JSON.parse(await file.text());
        if (typeof Platform.inspectBackup === "function") {
          const info = await Platform.inspectBackup(bundle);
          pendingRestore = { bundle, info };
          renderRestoreConfirm();
          if (st) st.textContent = "";
        } else {
          const res = await Platform.importBackup(bundle);
          const n = typeof res === "number" ? res : (res && res.count) || 0;
          if (st) st.textContent = uiL("Đã khôi phục " + n + " mục. Đang tải lại…", "Restored " + n + " record(s). Reloading…");
          await loadSaved();
        }
      } catch (e) {
        pendingRestore = null;
        renderRestoreConfirm();
        if (st) st.textContent = uiL("Tệp khôi phục không hợp lệ.", "Invalid backup file.");
      }
    });
  }
  el.walkBtn.addEventListener("click", () => { if (selRun) openWalk(selRun); });
  el.pathBtn.addEventListener("click", () => { if (selRun) buildPathNow(selRun); });
  el.form.addEventListener("submit", (e) => { e.preventDefault(); onBuild(); });
  el.stopBtn.addEventListener("click", () => stopRun(selRun));

  // ---------- focus box ----------
  function showFocus(stuck) {
    el.focusBox.hidden = !stuck;
    if (stuck) setMD(el.focusText, stuck);
  }

  // ---------- chat ----------
  let chatTurns = [];
  let chatCtl = null, chatBusy = false;
  let quote = null;

  function chatContext() {
    const lang = LANGS[el.lang.value] || "English";
    let path = "";
    if (view.plan && view.plan.theorems.length) {
      path = view.plan.theorems.map((th, t) => {
        const tr = view.tracks[t];
        const steps = tr && tr.steps.length
          ? tr.steps.map((s, i) => "  " + (i === tr.steps.length - 1 ? "★ " : letter(i) + ". ") + s.title + (s.idea ? " — " + s.idea : "") +
              (s.statement ? "\n    Statement: " + s.statement : "") +
              (s.practice || []).map((p, k) => "\n    Practice " + (k + 1) + ": " + p.q).join("")).join("\n")
          : "  (chain: " + th.chain.join(" → ") + " → the theorem)";
        return "Theorem " + (t + 1) + ": " + th.name + "\n  Statement: " + th.statement + "\n" + steps;
      }).join("\n\n");
    }
    return [
      "You are a patient, rigorous math tutor chatting with one student about the problem below. The student sees the same solution and learning path on their screen.",
      "", RULES, "", EXPLAIN, "",
      "STUDENT BACKGROUND (their words):", current.bg || "Not given.",
      "", current.profileText ? "STUDENT PROFILE:\n" + current.profileText.slice(0, 4000) + "\n" : "",
      stuckBlock(current.stuck),
      "PROBLEM:", current.problem || "(none yet)",
      "", "SOLUTION SHOWN TO THE STUDENT:", current.solution ? current.solution.slice(0, 30000) : "(not ready yet)",
      "", "LEARNING PATH SHOWN TO THE STUDENT (each founding theorem is built from their background in steps A, B, C, … then ★ the theorem):", path ? path.slice(0, 40000) : "(not ready yet)",
      "",
      selRun && selRun.coach && selRun.coach.study ? "STUDY MODE IS ON: the student is working the problem out by themselves and the solution is hidden from them. Never give the solution or the result of a step; guide with questions that reason backwards from the goal. Give a full step only if they say they truly don't know.\n" : "",
      "HOW TO REPLY:",
      "- Answer what the student asks, nothing more. Keep it short (usually under 180 words) unless they ask for a full explanation.",
      "- Build on what the profile says they know. End with one quick question to check understanding when that is useful.",
      "- When the student quotes a passage, explain exactly that passage: what it says, why it is true, and how it follows from what comes before it.",
      "- If they ask for the answer to a practice problem, give a hint first unless they insist.",
      "- If the student says something on the page is wrong, check it honestly. If the page is wrong, say so plainly and give the correction.",
      "- Follow the rigor rules in every computation you show.",
      "- Markdown with LaTeX ($...$ inline, $$...$$ display; never \\( \\) or \\[ \\]).",
      "- Reply in " + lang + ", unless the student writes in another language; then reply in theirs."
    ].join("\n");
  }
  function stickBottom() { el.chatLog.scrollTop = el.chatLog.scrollHeight; }
  function addMsg(role, src) {
    el.chatEmpty.hidden = true;
    const d = document.createElement("div");
    d.className = "chatmsg " + (role === "user" ? "user" : "bot");
    if (src) setMD(d, src);
    el.chatLog.appendChild(d);
    stickBottom();
    return d;
  }
  function quoteMd(qt) {
    return (qt.where ? "*From " + qt.where + ":*\n\n" : "") + qt.text.split("\n").map((l) => "> " + l).join("\n");
  }
  function setQuote(qt) {
    quote = qt;
    el.quoteChip.hidden = !qt;
    if (qt) {
      el.quoteWhere.textContent = qt.where ? "From " + qt.where : "Quoted";
      el.quoteText.textContent = qt.text;
    }
  }
  function chatErrorCopy(e) {
    const known = ["not_granted", "sampling_disabled", "capability_disabled", "not_declared", "capability_removed", "rate_limited", "session_expired", "refused", "prompt_too_large", "empty_completion"];
    return e && known.includes(e.code) ? errorCopy(e) : ("Couldn't reach " + BRAND + ". Send your message again.");
  }
  function openChat(focus) {
    el.chat.hidden = false;
    document.body.classList.add("chat-open");
    el.chatLaunch.setAttribute("aria-expanded", "true");
    if (focus) el.chatInput.focus();
  }
  function closeChat() {
    el.chat.hidden = true;
    document.body.classList.remove("chat-open");
    el.chatLaunch.setAttribute("aria-expanded", "false");
    el.chatLaunch.focus();
  }
  function resetChat() {
    if (chatCtl) chatCtl.abort();
    chatTurns.length = 0;
    el.chatLog.querySelectorAll(".chatmsg").forEach((n) => n.remove());
    el.chatEmpty.hidden = false;
    setQuote(null);
  }
  async function sendChat(text) {
    text = (text || "").trim();
    if ((!text && !quote) || chatBusy) return;
    if (!sample) {
      const m = addMsg("bot", ""); m.classList.add("err");
      m.textContent = Platform.name === "claude"
        ? "Chat needs Claude, which isn't available in this view. Open this page on claude.ai."
        : ("Chat needs " + BRAND + ", which isn't available in this view.");
      return;
    }
    let content = text;
    if (quote) content = quoteMd(quote) + "\n\n" + (text || "I don't understand this part. Please explain it step by step.");
    setQuote(null);
    el.chatInput.value = "";
    addMsg("user", content);
    chatTurns.push({ role: "user", content });
    const myTurns = chatTurns;
    const bot = addMsg("bot", "");
    bot.innerHTML = '<p class="footnote">Thinking…</p>';
    chatBusy = true; el.chatSend.disabled = true; el.chatStop.hidden = false;
    chatCtl = new AbortController();
    const draw = throttle((t) => { setMD(bot, t); stickBottom(); }, 500);
    try {
      const turns = myTurns.slice(-16);
      while (turns.length && turns[0].role !== "user") turns.shift();
      const { text: reply } = await sample([{ role: "user", content: chatContext() }, ...turns], {
        ...modelOpts(), effort: "medium", cache: false, signal: chatCtl.signal,
        onText: ({ text }) => draw(text)
      });
      draw.cancel();
      setMD(bot, reply);
      myTurns.push({ role: "assistant", content: reply });
    } catch (e) {
      draw.cancel();
      if (e && e.text) { setMD(bot, e.text); myTurns.push({ role: "assistant", content: e.text }); }
      else bot.remove();
      if (!(e && e.code === "cancelled")) { const m = addMsg("bot", ""); m.classList.add("err"); m.textContent = chatErrorCopy(e); }
    } finally {
      chatBusy = false; el.chatSend.disabled = false; el.chatStop.hidden = true;
      stickBottom();
    }
  }

  el.chatLaunch.addEventListener("click", () => openChat(true));
  // Phone: the floating help button covers the right edge of whatever is under it (the class table's scores),
  // so it slides away while the page scrolls down and comes back on scrolling up or at the end of the page.
  {
    const narrow = window.matchMedia("(max-width: 520px)");
    let lastY = window.scrollY;
    window.addEventListener("scroll", () => {
      const y = window.scrollY, atEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 40;
      if (!narrow.matches) el.chatLaunch.classList.remove("tucked");
      else if (Math.abs(y - lastY) > 8) el.chatLaunch.classList.toggle("tucked", y > lastY && y > 80 && !atEnd);
      if (Math.abs(y - lastY) > 8 || !narrow.matches) lastY = y;
    }, { passive: true });
  }
  el.chatClose.addEventListener("click", closeChat);
  el.chatClear.addEventListener("click", () => { resetChat(); el.chatInput.focus(); });
  el.chatStop.addEventListener("click", () => { if (chatCtl) chatCtl.abort(); });
  el.quoteRemove.addEventListener("click", () => { setQuote(null); el.chatInput.focus(); });
  el.chatForm.addEventListener("submit", (e) => { e.preventDefault(); sendChat(el.chatInput.value); });
  el.chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendChat(el.chatInput.value); }
  });
  el.chatSuggest.addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) sendChat(b.textContent); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!el.selTool.hidden) hideSel();
    else if (!el.chat.hidden) closeChat();
  });

  function rebuildChatLog() {
    if (chatCtl) chatCtl.abort();
    el.chatLog.querySelectorAll(".chatmsg").forEach((n) => n.remove());
    setQuote(null);
    el.chatEmpty.hidden = chatTurns.length > 0;
    chatTurns.forEach((t) => addMsg(t.role === "user" ? "user" : "bot", t.content));
  }

  // ---------- highlight to ask ----------
  let selPending = null, selTimer = null;
  function flatTex(t) { return String(t).replace(/\s*\n\s*/g, " ").trim(); }
  function selectionToText(range) {
    const anc = range.commonAncestorContainer;
    const ancEl = anc.nodeType === 1 ? anc : anc.parentElement;
    const inside = ancEl && ancEl.closest("mjx-container");
    if (inside) { const t = inside.getAttribute("data-tex"); return t ? "$" + flatTex(t) + "$" : inside.textContent; }
    const frag = range.cloneContents();
    frag.querySelectorAll("mjx-container").forEach((c) => {
      const t = c.getAttribute("data-tex");
      const disp = c.getAttribute("data-display") === "1";
      c.replaceWith(document.createTextNode(t ? (disp ? " $$" + flatTex(t) + "$$ " : "$" + flatTex(t) + "$") : c.textContent));
    });
    frag.querySelectorAll("mjx-assistive-mml, .spinner, .sect-btn, .sect-practice").forEach((n) => n.remove());
    const div = document.createElement("div");
    div.appendChild(frag);
    div.querySelectorAll("p, li, h2, h3, tr, blockquote").forEach((n) => n.append("\n"));
    div.querySelectorAll("td, th").forEach((n) => n.append(" "));
    return div.textContent.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }
  function whereLabel(node) {
    const step = node.closest(".step[data-key]");
    if (step) {
      const [t, s] = step.dataset.key.split("-").map(Number);
      return "Theorem " + (t + 1) + ", " + (isTheoremNode(t, s) ? "the theorem" : "step " + letter(s)) + " (" + flatTex(nodeTitle(t, s)) + ")";
    }
    if (node.closest(".step")) return "the “putting it together” page";
    if (node.closest("#solution")) return "the solution";
    const mcq = node.closest(".mcq");
    if (mcq) return "the theorem check, " + mcq.querySelector(".theorem").textContent;
    if (node.closest(".chatmsg")) return "an earlier chat reply";
    if (node.closest("#checkPanel")) return "the checker's report";
    if (node.closest("#profileBox")) return "what you assume I know";
    if (node.closest("#startBox")) return "the start of the path";
    if (node.closest("#overview")) return "the list of theorems";
    if (node.closest("#focusBox")) return "my sticking point";
    return "the page";
  }
  function hideSel() { el.selTool.hidden = true; selPending = null; }
  function updateSelTool() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return hideSel();
    const r = sel.getRangeAt(0);
    const anc = r.commonAncestorContainer;
    const node = anc.nodeType === 1 ? anc : anc.parentElement;
    if (!node || !node.closest("#results, #chatLog") || node.closest("textarea, input, select")) return hideSel();
    const text = selectionToText(r);
    if (text.replace(/\s/g, "").length < 2) return hideSel();
    const rect = r.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return hideSel();
    selPending = { text: text.slice(0, 2000), where: whereLabel(node) };
    el.selTool.hidden = false;
    const w = el.selTool.offsetWidth, h = el.selTool.offsetHeight;
    let top = rect.top - h - 8;
    if (top < 8) top = rect.bottom + 8;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, window.innerWidth - w - 8));
    el.selTool.style.top = top + "px";
    el.selTool.style.left = left + "px";
  }
  document.addEventListener("selectionchange", () => { clearTimeout(selTimer); selTimer = setTimeout(updateSelTool, 150); });
  window.addEventListener("scroll", () => { if (!el.selTool.hidden) updateSelTool(); }, { passive: true });
  el.chatLog.addEventListener("scroll", () => { if (!el.selTool.hidden) updateSelTool(); }, { passive: true });
  el.selTool.addEventListener("mousedown", (e) => e.preventDefault());
  el.selExplain.addEventListener("click", () => {
    const p = selPending; if (!p) return;
    hideSel(); window.getSelection().removeAllRanges();
    setQuote(p); openChat(false); sendChat("");
  });
  el.selAsk.addEventListener("click", () => {
    const p = selPending; if (!p) return;
    hideSel(); window.getSelection().removeAllRanges();
    setQuote(p); openChat(true);
  });

  // ---------- example on load (never saved) ----------
  let demoRun = null;
  function loadDemo() {
    el.problem.value = q("#demo-problem").textContent.trim();
    el.background.value = q("#demo-background").textContent.trim();
    const R = newRun({ demo: true, title: "Example", status: "done" });
    const profile = parseProfile(q("#demo-profile").textContent);
    Object.assign(R.ctx, { problem: el.problem.value, problemRaw: el.problem.value, bg: el.background.value, stuck: "", lang: "English", solution: q("#demo-solution").textContent, profile, profileText: profileToText(profile) });
    R.solutionFinal = true;
    R.view.profile = profile;
    R.solMeta = "Example";
    const dv = q("#demo-verify").textContent;
    R.checks = tag(dv, "checks"); R.issues = tag(dv, "issues");
    R.badge = { kind: "ok", text: "Verified" };
    R.checkSummary = "Passed the independent check.";
    R.sources = [{ title: "Web sources.", note: " Web search isn't run for the example.", results: [] }];
    R.toolLog = q("#demo-toollog").textContent.trim().split("\n").map((line) => { const i = line.indexOf(" · "); return [line.slice(0, i), line.slice(i + 3)]; });
    applyPlan(R, q("#demo-plan").textContent, true);
    R.ctx.plan = R.view.plan;
    R.view.tracks = R.view.plan.theorems.map(() => ({ status: "pending", steps: [] }));
    ["#demo-track-1", "#demo-track-2"].forEach((id, t) => { if (R.view.tracks[t]) applyTrack(R, t, q(id).textContent, true); });
    demoRun = R;
    runs.push(R);
    selectRun(R, "solution");
  }
  loadDemo();
  showPage((location.hash || "").slice(1) || "solve", true);

  // ---------- connect to Claude, the search connector and storage ----------
  function normalizeMech(m) {
    return Object.assign({ summary: "", statement: "", chain: [], uses: [], quiz: { right: 0, wrong: 0 }, practiced: 0, extra: [], firstSeen: Date.now(), lastSeen: Date.now() }, m, {
      quiz: Object.assign({ right: 0, wrong: 0 }, m.quiz || {}), uses: m.uses || [], extra: m.extra || [], chain: m.chain || []
    });
  }
  async function loadSaved() {
    await Store.init();
    await FactCache.init();
    await PathTracks.init();
    try { if (typeof Variants !== "undefined" && Variants) await Variants.init(); } catch (e) {}
    gwStoreReady();
    matsLoad();
    renderStoreNote();
    if (Store.mode === "none") return;
    const [probs, mechs] = await Promise.all([Store.listProblems(), Store.listMechs()]);
    const seen = new Set(History.list.map((p) => p.id));
    History.list = History.list.concat(probs.filter((p) => p && p.id && !seen.has(p.id)));
    mechs.forEach((m) => { if (m && m.id) Hub.mechs.set(m.id, normalizeMech(m)); });
    try { if (typeof Learner !== "undefined" && Learner) await Learner.init(); } catch (e) {}
    try { if (typeof Placement !== "undefined" && Placement) await Placement.init(); } catch (e) {}
    try { if (typeof Lessons !== "undefined" && Lessons) await Lessons.init(); } catch (e) {}
    try { if (typeof Mistakes !== "undefined" && Mistakes) await Mistakes.init(); } catch (e) {}
    try { if (typeof FixLoop !== "undefined") await FixLoop.init(); } catch (e) {}
    try { if (typeof Homework !== "undefined" && Homework) await Homework.init(); } catch (e) {}
    if (!el.pageHistory.hidden) renderHistory();
    if (!el.pageHub.hidden) renderHub();
  }
  (async () => {
    el.runBtn.disabled = true;
    const saved = loadSaved().catch(() => {});
    try { await Platform.init(); } catch (e) {}
    sample = Platform.sample ? withRetry(Platform.sample) : null;
    mcp = Platform.search || null;
    downloads = Platform.download || null;
    if (!sample) {
      el.runBtn.disabled = true;
      setWebStatus("webStatusNeedsClaude");
      const brand = Platform.brand || "Claude";
      setStatus(Platform.name === "claude"
        ? "Open this page on claude.ai to solve problems with Claude. The example below still works."
        : ("Connect to " + brand + " to solve problems. The example below still works."));
      document.querySelectorAll('[data-act="check"], [data-act="more"], .sect-btn, [data-act="gen"]').forEach((b) => (b.hidden = true));
      await saved;
      return;
    }
    try {
      const lim = await sample.limits();
      sampleLimits = lim || null;
      canImages = !!(lim && lim.images);
      canTools = !!(lim && lim.tools) && !!window.math;
      fillModels(!!(lim && Array.isArray(lim.modelTiers) && lim.modelTiers.includes("inherit")));
      if (canImages && lim.images.mediaTypes) el.photo.accept = lim.images.mediaTypes.join(",");
    } catch (e) { canImages = false; canTools = false; }
    el.photoBtn.hidden = !canImages;
    document.querySelectorAll('[data-act="check"], [data-act="more"], [data-act="gen"]').forEach((b) => (b.hidden = false));
    el.runBtn.disabled = false;

    if (!Platform.search || !Platform.search.available) {
      webReady = false;
      setWebStatus("webStatusUnavailable", true);
    } else {
      try {
        const st = await Platform.search.status();
        webReady = !!(st && st.ready);
        setWebStatus((st && st.key) || "webStatusReady", !!(st && st.err));
      } catch (e) {
        webReady = true;
        setWebStatus("webStatusMaybe");
      }
    }
    await saved;
  })();

  // ---------- Job 24: Gemini-only About note (Settings) & First-run setup screen ----------
  function renderGeminiAbout() {
    const box = q("#geminiAboutBox");
    if (!box || typeof Platform === "undefined" || !Platform || Platform.name === "claude") return;
    box.hidden = false;
    const vi = uiVi();
    const tEl = q("#geminiAboutTitle"), mEl = q("#geminiAboutModel"), eEl = q("#geminiAboutEngines"), qEl = q("#geminiAboutQuota");
    if (tEl) tEl.textContent = vi ? "Giới thiệu phiên bản " + BRAND : "About this " + BRAND + " build";
    const usedId = Platform.lastModelUsed || null;
    const active = modelInfo();
    const usedSpec = usedId && MODELS.find((x) => x.id === usedId);
    const usedLabel = usedSpec ? modelDisplayName(usedSpec) + " (" + usedId + ")" : (usedId || modelDisplayName(active));
    if (mEl) {
      mEl.textContent = usedId
        ? (vi ? "Mô hình vừa trả lời (X-Gemini-Model-Used): " : "Last model that answered (X-Gemini-Model-Used): ") + usedLabel
        : (vi ? "Mô hình đang chọn: " : "Selected model: ") + usedLabel;
    }
    if (eEl) {
      eEl.textContent = vi
        ? "Các máy chứng minh toán học (AlphaGeometry 2 DDAR & SymPy) chạy độc lập ngay trong trình duyệt để kiểm chứng lời giải, không phụ thuộc vào " + BRAND + "."
        : "The math proof engines (AlphaGeometry 2 DDAR & SymPy) run locally in your browser and verify solutions independently of " + BRAND + ".";
    }
    const qt = Platform.lastQuota;
    if (qEl) {
      if (qt && typeof qt.callsRemaining === "number") {
        const k = (n) => (n >= 1000000 ? (n / 1000000).toFixed(2) + "M" : n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
        const fmtUsd = (v) => "$" + (v < 0.01 ? v.toFixed(4) : v.toFixed(2));
        const tokPart = typeof qt.tokensRemaining === "number" ? (" · " + k(qt.tokensRemaining) + "/" + k(qt.tokensCap || 0) + " tokens") : "";
        const usdPart = typeof qt.costRemainingUsd === "number" ? (" · " + fmtUsd(qt.costRemainingUsd) + "/" + fmtUsd(qt.costCapUsd || 0)) : "";
        qEl.textContent = (vi ? "Hạn mức máy chủ hôm nay còn lại: " : "Server daily cap left: ") +
          qt.callsRemaining + "/" + (qt.callsCap || 0) + (vi ? " lượt" : " calls") + tokPart + usdPart + ".";
      } else {
        qEl.textContent = "";
      }
    }
  }
  function syncFirstRunLabels() {
    const card = q("#firstRunCard");
    if (!card || card.hidden) return;
    const vi = uiVi();
    if (q("#frTitle")) q("#frTitle").textContent = vi ? "Chào mừng đến với Math Path Tutor (" + BRAND + ")" : "Welcome to Math Path Tutor (" + BRAND + ")";
    if (q("#frSubtitle")) q("#frSubtitle").textContent = vi
      ? "Chọn ngôn ngữ, kiến thức bạn đã học và cách trình bày lời giải. Bạn luôn có thể đổi lại trong Cài đặt."
      : "Pick your language, what you have learnt, and how solutions should be written. You can change these anytime in Settings.";
    if (q("#frLangLbl")) q("#frLangLbl").textContent = vi ? "Ngôn ngữ" : "Language";
    if (q("#frPresentLbl")) q("#frPresentLbl").textContent = vi ? "Cách trình bày lời giải" : "How to write solutions";
    if (q("#frPresentKey")) q("#frPresentKey").textContent = vi ? "Đáp án thi vào lớp 10" : "Grade-10 entrance exam answer key";
    if (q("#frPresentDetail")) q("#frPresentDetail").textContent = vi ? "Giải thích chi tiết" : "Detailed explanation";
    if (q("#frBgLbl")) q("#frBgLbl").textContent = vi ? "Lớp / chương trình học (“Những gì bạn đã học”)" : "Grade / curriculum (“What I've learnt”)";
    if (q("#frSaveBtn")) q("#frSaveBtn").textContent = vi ? "Lưu & bắt đầu" : "Save & start";
    if (q("#frSkipBtn")) q("#frSkipBtn").textContent = vi ? "Bỏ qua" : "Skip for now";
  }
  if (typeof Platform !== "undefined" && Platform && Platform.name !== "claude") {
    try {
      const savedBg = localStorage.getItem("mpt-bg");
      if (savedBg && el.background) el.background.value = savedBg;
    } catch (e) {}
    if (el.background) {
      el.background.addEventListener("input", () => {
        try { localStorage.setItem("mpt-bg", el.background.value); } catch (e) {}
      });
    }
    if (typeof Platform.onUsageUpdate === "function") {
      Platform.onUsageUpdate(() => {
        renderGeminiAbout();
        if (selRun) renderUsage(selRun);
      });
    }
    renderGeminiAbout();

    const frCard = q("#firstRunCard");
    let frDone = false;
    try { frDone = localStorage.getItem("mpt-firstrun-done") === "1"; } catch (e) {}
    if (frCard && !frDone) {
      frCard.hidden = false;
      const frLang = q("#frLang"), frPresent = q("#frPresent"), frBg = q("#frBg");
      if (frLang) frLang.value = uiVi() ? "vi" : "en";
      if (frPresent && el.presentSel) frPresent.value = el.presentSel.value || (uiVi() ? "key" : "detail");
      if (frBg && el.background) frBg.value = el.background.value || "";
      syncFirstRunLabels();

      if (frLang) {
        frLang.addEventListener("change", () => {
          const v = frLang.value;
          const uiSel = q("#uiLang");
          if (uiSel) { uiSel.value = v; uiSel.dispatchEvent(new Event("change")); }
          if (el.lang) { el.lang.value = v; el.lang.dispatchEvent(new Event("change")); }
          if (frPresent && el.presentSel) frPresent.value = el.presentSel.value;
          syncFirstRunLabels();
        });
      }
      if (q("#frBgChips") && frBg) {
        q("#frBgChips").addEventListener("click", (e) => {
          const b = e.target.closest("button"); if (!b) return;
          const cur = frBg.value.trim();
          frBg.value = cur ? (cur + ", " + b.textContent) : b.textContent;
        });
      }
      if (q("#frSaveBtn")) {
        q("#frSaveBtn").addEventListener("click", () => {
          const vLang = frLang ? frLang.value : (uiVi() ? "vi" : "en");
          const uiSel = q("#uiLang");
          if (uiSel && uiSel.value !== vLang) { uiSel.value = vLang; uiSel.dispatchEvent(new Event("change")); }
          if (el.lang) { el.lang.value = vLang; el.lang.dispatchEvent(new Event("change")); }
          if (frPresent && el.presentSel) {
            el.presentSel.value = frPresent.value;
            el.presentSel.dispatchEvent(new Event("change"));
          }
          if (frBg && el.background) {
            el.background.value = frBg.value.trim();
            el.background.dispatchEvent(new Event("input"));
            try { localStorage.setItem("mpt-bg", el.background.value); } catch (e) {}
          }
          try { localStorage.setItem("mpt-firstrun-done", "1"); } catch (e) {}
          frCard.hidden = true;
        });
      }
      if (q("#frSkipBtn")) {
        q("#frSkipBtn").addEventListener("click", () => {
          try { localStorage.setItem("mpt-firstrun-done", "1"); } catch (e) {}
          frCard.hidden = true;
        });
      }
    }
  }
