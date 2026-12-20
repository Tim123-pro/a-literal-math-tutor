  // ---------- the student's own documents: solve with what they were taught ----------
  // A textbook chapter, a teacher's handout, class notes. Each document is read once: typed PDFs, Word files and
  // text in the browser (no Claude usage); photos and scanned pages by Claude. Then one call sums up what it
  // teaches (definitions, theorems as stated, methods, notation, exercise types). The text and that summary are
  // saved, so a document is never paid for twice. Every solve gets the summaries of the documents in use plus
  // the passages most related to the problem, and must build the solution from them.
  const MATS = { list: [], text: new Map(), loaded: false, reading: new Map() };
  const MAT_LIMITS = { files: 20, pages: 400, chars: 300000, part: 100000, ocrPages: 30, digestIn: 26000, digestOut: 2400, inUse: 6000, excerpts: 3200 };
  const MAMMOTH = "https://cdn.jsdelivr.net/npm/mammoth@1.9.0/mammoth.browser.min.js";
  const matKey = (id, n) => "mat-" + id + "-" + n;
  async function matsLoad() {
    try { MATS.list = (await Store.getKV("mats", null)) || []; } catch (e) { MATS.list = []; }
    MATS.loaded = true;
    matsRender();
  }
  function matsSaveIndex() { return Store.setKV("mats", MATS.list); }
  function matsInUse() { return MATS.list.filter((m) => m.on && m.digest); }
  // what a run records: which documents (and which version of their summaries) it was solved with
  function matsSnapshot() {
    const use = matsInUse();
    if (!use.length) return null;
    return { key: hashStr(use.map((m) => m.id + ":" + hashStr(m.digest)).join("|")), ids: use.map((m) => m.id), names: use.map((m) => m.name) };
  }
  async function matsText(m) {
    if (MATS.text.has(m.id)) return MATS.text.get(m.id);
    const parts = [];
    for (let n = 0; n < (m.parts || 0); n++) parts.push((await Store.getKV(matKey(m.id, n), "")) || "");
    const t = parts.join("");
    MATS.text.set(m.id, t);
    return t;
  }

  // ---------- reading a file ----------
  function matsOcrPrompt(name, pageNo, pages) {
    return [
      "This is page " + pageNo + (pages ? " of " + pages : "") + " of a student's study material (\"" + name + "\": a textbook, handout or class notes).",
      "Transcribe it EXACTLY, in reading order: headings, definitions, theorems, worked examples, exercises. Keep the document's own words, numbering (Định lý 2, Ví dụ 3, Bài 5, …) and notation; never add, correct or explain anything.",
      "Math in $…$ LaTeX. Keep Vietnamese exactly, with its diacritics. A figure becomes one line [figure: what it shows]. Unreadable text becomes [?].",
      "OUTPUT only: <page>…</page>"
    ].join("\n");
  }
  async function matsOcr(blob, name, pageNo, pages) {
    const res = await sample(matsOcrPrompt(name, pageNo, pages), modelOptsFor(null, { effort: "low", images: [blob], cache: false }));
    return (tag(res.text, "page") || "").trim();
  }
  async function matsPdfText(file, onStep) {
    await loadScript(PDFJS[0]); await loadScript(PDFJS[1]);
    const lib = window.pdfjsLib;
    if (!lib) throw new Error(uiL("Không mở được trình đọc PDF.", "The PDF reader didn't load."));
    lib.GlobalWorkerOptions.workerSrc = PDFJS[1];
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const n = Math.min(pdf.numPages, MAT_LIMITS.pages);
    const pages = [], scanned = [];
    for (let i = 1; i <= n; i++) {
      onStep(uiL("Đang đọc trang ", "Reading page ") + i + "/" + n + "…");
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const t = tc.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      pages.push(t);
      if (t.replace(/\s+/g, "").length < 40) scanned.push(i);
    }
    // pages with no text layer are photos or scans: Claude reads them (up to a limit)
    const ocr = scanned.slice(0, MAT_LIMITS.ocrPages);
    for (let k = 0; k < ocr.length; k++) {
      const i = ocr[k];
      onStep(uiL("Trang quét: " + BRAND + " đang đọc ", "Scanned page: " + BRAND + " is reading ") + (k + 1) + "/" + ocr.length + "…");
      const page = await pdf.getPage(i);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 1800 / Math.max(vp0.width, vp0.height)) });
      const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      const blob = await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.9));
      pages[i - 1] = await matsOcr(blob, file.name, i, n);
    }
    return {
      text: pages.map((t, i) => (t ? "[p. " + (i + 1) + "]\n" + t : "")).filter(Boolean).join("\n\n"),
      pages: n, ocr: ocr.length,
      skipped: (pdf.numPages > n ? pdf.numPages - n : 0) + (scanned.length - ocr.length)
    };
  }
  async function matsExtract(file, onStep) {
    const name = file.name || "document", lower = name.toLowerCase();
    if (/pdf$/i.test(file.type) || lower.endsWith(".pdf")) return matsPdfText(file, onStep);
    if (lower.endsWith(".docx") || /wordprocessingml/.test(file.type)) {
      onStep(uiL("Đang đọc tệp Word…", "Reading the Word file…"));
      await loadScript(MAMMOTH);
      if (!window.mammoth) throw new Error(uiL("Không mở được trình đọc Word.", "The Word reader didn't load."));
      const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return { text: String(r.value || "").replace(/\n{3,}/g, "\n\n").trim(), pages: 0, ocr: 0, skipped: 0 };
    }
    if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|heic|gif)$/.test(lower)) {
      onStep(uiL(BRAND + " đang đọc ảnh…", BRAND + " is reading the photo…"));
      return { text: await matsOcr(await shrinkImage(file, 2000), name, 1, 1), pages: 1, ocr: 1, skipped: 0 };
    }
    if (lower.endsWith(".doc")) throw new Error(uiL("Tệp .doc cũ chưa đọc được: hãy lưu thành .docx hoặc PDF.", "Old .doc files can't be read: save it as .docx or PDF."));
    onStep(uiL("Đang đọc…", "Reading…"));
    return { text: String(await file.text()).trim(), pages: 0, ocr: 0, skipped: 0 };
  }

  // ---------- what a document teaches (one call per document, saved) ----------
  function matsDigestInput(text) {
    if (text.length <= MAT_LIMITS.digestIn) return text;
    // long documents: the opening, then every line that names a definition, theorem, method or example
    const head = text.slice(0, Math.round(MAT_LIMITS.digestIn * 0.45));
    const key = /^\s*(\[p\. \d+\]|#+|(chương|bài|§|phần|mục|định nghĩa|định lý|định lí|tính chất|hệ quả|bổ đề|chú ý|nhận xét|phương pháp|quy tắc|công thức|ví dụ|dạng|chapter|section|lesson|definition|theorem|property|corollary|lemma|note|remark|method|rule|formula|example)\b)/i;
    const lines = text.slice(head.length).split("\n");
    const picked = [];
    let size = 0;
    for (let i = 0; i < lines.length && size < MAT_LIMITS.digestIn * 0.55; i++) {
      if (!key.test(lines[i])) continue;
      const chunk = lines.slice(i, i + 3).join("\n").slice(0, 500);
      picked.push(chunk); size += chunk.length + 1;
    }
    return head + "\n…\n" + picked.join("\n");
  }
  function matsDigestPrompt(name, text) {
    return [
      "A student uploaded this study material (\"" + name + "\"). A tutor will solve problems for this student USING ONLY what the material teaches, so list exactly what it teaches.",
      "",
      "MATERIAL (text read from the file; [p. N] marks pages):",
      matsDigestInput(text),
      "",
      "Write, in " + LANGS[el.lang.value] + ", at most " + MAT_LIMITS.digestOut + " characters:",
      "<level>One line: the course, grade or level the material is for, if it shows.</level>",
      "<digest>Markdown with these short sections (skip one that is empty):",
      "**Topics** — the topics covered.",
      "**Definitions** — each term and its definition, briefly.",
      "**Theorems and formulas** — each one stated as the material states it, with its own name or number and page, e.g. 'Định lý 2 (tr. 14): …'.",
      "**Methods** — each technique as the material teaches it, in its steps (e.g. 'Lập bảng xét dấu: …').",
      "**Notation and layout** — the symbols, names and way of writing answers the material uses.",
      "**Exercise types** — the kinds of problems it practises.",
      "</digest>",
      "Math in $…$. Nothing that is not in the material."
    ].join("\n");
  }

  // ---------- adding and removing documents ----------
  async function matsAdd(files) {
    if (!sample) { matsNote(Platform.name === "claude" ? uiL("Cần mở trang trên claude.ai để đọc tài liệu.", "Open this page on claude.ai to read documents.") : uiL("Cần kết nối " + BRAND + " để đọc tài liệu.", "Connect to " + BRAND + " to read documents.")); return; }
    for (const file of files) {
      if (MATS.list.length + MATS.reading.size >= MAT_LIMITS.files) { matsNote(uiL("Tối đa " + MAT_LIMITS.files + " tài liệu.", "At most " + MAT_LIMITS.files + " documents.")); break; }
      const id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const job = { id, name: file.name || "document", step: uiL("Đang chuẩn bị…", "Preparing…"), error: "" };
      MATS.reading.set(id, job); matsRender();
      try {
        const got = await matsExtract(file, (t) => { job.step = t; matsRender(); });
        let text = got.text;
        if (text.replace(/\s+/g, "").length < 20) throw new Error(uiL("Không tìm thấy chữ trong tệp này.", "No text found in this file."));
        let cut = 0;
        if (text.length > MAT_LIMITS.chars) { cut = text.length - MAT_LIMITS.chars; text = text.slice(0, MAT_LIMITS.chars); }
        job.step = uiL(BRAND + " đang tóm tắt những gì tài liệu dạy…", BRAND + " is summing up what it teaches…"); matsRender();
        const res = await sample(matsDigestPrompt(job.name, text), lightOptsFor(null, { effort: "medium", cache: false }));
        const digest = (tag(res.text, "digest") || "").trim();
        if (!digest) throw { code: "bad_output" };
        const parts = Math.ceil(text.length / MAT_LIMITS.part);
        for (let n = 0; n < parts; n++) {
          const ok = await Store.setKV(matKey(id, n), text.slice(n * MAT_LIMITS.part, (n + 1) * MAT_LIMITS.part));
          if (Store.mode !== "none" && !ok) throw new Error(uiL("Không lưu được tài liệu (bộ nhớ đầy?).", "Couldn't save the document (storage full?)."));
        }
        MATS.text.set(id, text);
        MATS.list.push({ id, name: job.name, at: Date.now(), on: true, parts, chars: text.length, pages: got.pages, ocr: got.ocr,
          skipped: got.skipped, cut, level: (tag(res.text, "level") || "").trim(), digest: digest.slice(0, MAT_LIMITS.digestOut + 400) });
        await matsSaveIndex();
        MATS.reading.delete(id);
      } catch (e) {
        job.step = "";
        job.error = e && e.code === "bad_output" ? uiL("Chưa tóm tắt được tài liệu, thử lại.", "Couldn't sum up the document; try again.") : (e && e.message) || errorCopy(e);
      }
      matsRender();
    }
  }
  function matsRemove(m) {
    if (!confirm(uiL("Bỏ tài liệu “" + m.name + "”?", "Remove “" + m.name + "”?"))) return;
    MATS.list = MATS.list.filter((x) => x.id !== m.id);
    for (let n = 0; n < (m.parts || 0); n++) Store.delKV(matKey(m.id, n));
    MATS.text.delete(m.id);
    matsSaveIndex(); matsRender();
  }

  // ---------- the passages most related to a problem (no Claude usage) ----------
  const MAT_STOP = new Set("cho cua va la cac mot nhung voi de trong khi thi neu ta co duoc nay do tren duoi hay hoac the and of to in for is are be by with that this on at as an or if then we it from which".split(" "));
  function matsTokens(s) {
    const w = String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d")
      .replace(/\\([a-z]+)/g, " $1 ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((x) => x.length > 1 && !MAT_STOP.has(x));
    const out = new Set(w);
    for (let i = 0; i + 1 < w.length; i++) out.add(w[i] + "_" + w[i + 1]);   // word pairs: "phuong_trinh", "xet_dau"
    return out;
  }
  function matsChunks(m, text) {
    const out = [];
    let page = "", cur = "";
    const flush = () => { if (cur.trim()) out.push({ doc: m.name, page, text: cur.trim() }); cur = ""; };
    text.split(/\n{2,}/).forEach((para) => {
      const pm = para.match(/^\[p\. (\d+)\]\n?/);
      if (pm) { flush(); page = pm[1]; para = para.slice(pm[0].length); }
      if (cur.length + para.length > 900) flush();
      cur += (cur ? "\n\n" : "") + para;
    });
    flush();
    return out;
  }
  async function matsExcerpts(problem, use) {
    const chunks = [];
    for (const m of use) matsChunks(m, await matsText(m)).forEach((c) => chunks.push(c));
    if (!chunks.length) return "";
    const toks = chunks.map((c) => matsTokens(c.text));
    const df = new Map();
    toks.forEach((ts) => ts.forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
    const q = matsTokens(problem);
    const scored = chunks.map((c, i) => {
      let s = 0;
      q.forEach((t) => { if (toks[i].has(t)) s += Math.log(1 + chunks.length / df.get(t)) * (t.includes("_") ? 1.6 : 1); });
      return { c, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    // only passages close to the best match: a passage sharing a few common words ("phương trình") stays out
    const best = scored.length ? scored[0].s : 0;
    for (let i = scored.length - 1; i >= 0; i--) if (scored[i].s < best * 0.4) scored.splice(i, 1);
    const picked = [];
    let size = 0;
    for (const x of scored) {
      const t = x.c.text.slice(0, 1200);
      if (size + t.length > MAT_LIMITS.excerpts) continue;
      picked.push("— " + x.c.doc + (x.c.page ? ", tr. " + x.c.page : "") + ":\n" + t); size += t.length;
      if (size > MAT_LIMITS.excerpts * 0.9) break;
    }
    return picked.join("\n\n");
  }
  // Fills ctx.matsDigest (what the documents teach) and ctx.matsExcerpts (the passages for this problem).
  async function matsPrepare(ctx) {
    ctx.matsDigest = ""; ctx.matsExcerpts = "";
    if (!ctx.mats || !ctx.mats.ids || !ctx.mats.ids.length) return;
    if (!MATS.loaded) await matsLoad();
    const use = MATS.list.filter((m) => ctx.mats.ids.includes(m.id) && m.digest);
    if (!use.length) return;
    const each = Math.floor(MAT_LIMITS.inUse / use.length);
    ctx.matsDigest = use.map((m) => "### " + m.name + (m.level ? " (" + m.level + ")" : "") + "\n" + m.digest.slice(0, each)).join("\n\n");
    try { ctx.matsExcerpts = await matsExcerpts(ctx.problemRaw || ctx.problem || "", use); } catch (e) { ctx.matsExcerpts = ""; }
  }
  function materialsBlock(ctx, withExcerpts) {
    if (!ctx.matsDigest) return "";
    const vi = /Vietnamese/.test(ctx.lang || "");
    return [
      "THE STUDENT'S OWN MATERIALS: documents they uploaded (their textbook, handouts, class notes). This is what they have been taught; it decides what they know.",
      ctx.matsDigest,
      withExcerpts && ctx.matsExcerpts ? "\nPASSAGES FROM THE MATERIALS MOST RELATED TO THIS PROBLEM:\n" + ctx.matsExcerpts : "",
      "",
      "MATERIALS FIRST: build every step from the definitions, theorems, methods, notation and layout in these materials, and the first time you use one, cite it briefly in brackets, e.g. (" + (vi ? "Định lý 2 – tr. 14" : "Theorem 2 – p. 14") + "). " +
        "Use anything that is not in them ONLY when the problem cannot be done with them; then start that step with **" + (vi ? "Ngoài tài liệu:" : "Beyond your materials:") + "**, say in one sentence why it is needed, and explain it from scratch.",
      ""
    ].join("\n");
  }

  // ---------- the panel under "What you already know" ----------
  function matsNote(t) { const n = q("#matsNote"); if (n) n.textContent = t || ""; }
  function matsRender() {
    const ul = q("#matsList"); if (!ul) return;
    ul.innerHTML = "";
    const k = (n) => (n >= 1000 ? Math.round(n / 1000) + "k" : String(n));
    MATS.list.forEach((m) => {
      const li = document.createElement("li"); li.className = "mat" + (m.on ? "" : " off");
      const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!m.on; cb.title = uiL("Dùng tài liệu này khi giải", "Use this document when solving");
      cb.setAttribute("aria-label", uiL("Dùng ", "Use ") + m.name);
      cb.addEventListener("change", () => { m.on = cb.checked; matsSaveIndex(); matsRender(); });
      const det = document.createElement("details");
      const sm = document.createElement("summary");
      const nm = document.createElement("span"); nm.className = "mat-name"; nm.textContent = m.name; sm.appendChild(nm);
      const meta = document.createElement("span"); meta.className = "footnote mat-meta";
      meta.textContent = [m.pages ? m.pages + uiL(" trang", " pages") : k(m.chars) + uiL(" ký tự", " characters"),
        m.ocr ? m.ocr + uiL(" trang do " + BRAND + " đọc", " read by " + BRAND) : "",
        m.skipped ? uiL("bỏ qua " + m.skipped + " trang", m.skipped + " pages left out") : "",
        m.cut ? uiL("quá dài, chỉ giữ phần đầu", "too long: the start was kept") : ""].filter(Boolean).join(" · ");
      sm.appendChild(meta); det.appendChild(sm);
      const dg = document.createElement("div"); dg.className = "md mat-digest"; setMD(dg, (m.level ? "_" + m.level + "_\n\n" : "") + m.digest); det.appendChild(dg);
      const rm = document.createElement("button"); rm.type = "button"; rm.className = "textbtn danger"; rm.textContent = "×"; rm.title = uiL("Bỏ tài liệu", "Remove"); rm.setAttribute("aria-label", uiL("Bỏ ", "Remove ") + m.name);
      rm.addEventListener("click", () => matsRemove(m));
      li.appendChild(cb); li.appendChild(det); li.appendChild(rm); ul.appendChild(li);
    });
    MATS.reading.forEach((j) => {
      const li = document.createElement("li"); li.className = "mat reading";
      const nm = document.createElement("span"); nm.className = "mat-name"; nm.textContent = j.name;
      const st = document.createElement("span"); st.className = "footnote " + (j.error ? "coach-err" : "mat-meta"); st.textContent = j.error || j.step;
      li.appendChild(nm); li.appendChild(st);
      if (j.error) { const x = document.createElement("button"); x.type = "button"; x.className = "textbtn"; x.textContent = "×"; x.setAttribute("aria-label", uiL("Đóng", "Dismiss")); x.addEventListener("click", () => { MATS.reading.delete(j.id); matsRender(); }); li.appendChild(x); }
      ul.appendChild(li);
    });
    const use = matsInUse().length;
    matsNote(MATS.list.length ? (use ? uiL("Bài sẽ được giải bằng kiến thức trong " + use + " tài liệu đang chọn; chỉ dùng cách ngoài tài liệu khi thật cần (và ghi rõ).", "Problems are solved with what the " + use + " ticked document(s) teach; anything beyond them is used only when needed, and marked.") : uiL("Không tài liệu nào được chọn: bài sẽ giải theo phần mô tả ở trên.", "No document ticked: problems are solved from the description above.")) : "");
  }
  (function matsWire() {
    const fi = q("#matsFile"); if (!fi) return;
    fi.addEventListener("change", () => { const list = [...(fi.files || [])]; fi.value = ""; if (list.length) matsAdd(list); });
  })();
