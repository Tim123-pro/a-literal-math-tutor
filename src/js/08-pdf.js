  // ---------- PDF of the write-up ----------
  const PDF_LIBS = [
    "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"
  ];
  function loadScript(src) {
    return new Promise((res, rej) => {
      if ([...document.scripts].some((x) => x.src === src)) return res();
      const sc = document.createElement("script");
      sc.src = src; sc.onload = () => res(); sc.onerror = () => rej(new Error("couldn't load " + src));
      document.head.appendChild(sc);
    });
  }
  function solutionSections(md) {
    const parts = [];
    String(md || "").split(/^##(?!#)\s*/m).forEach((chunk, i) => {
      if (i === 0 && !/^##/.test(String(md).trim())) { if (chunk.trim()) parts.push({ head: "", body: chunk }); return; }
      const nl = chunk.indexOf("\n");
      parts.push({ head: (nl < 0 ? chunk : chunk.slice(0, nl)).trim(), body: nl < 0 ? "" : chunk.slice(nl + 1) });
    });
    const find = (re, idx) => parts.find((p) => re.test(p.head)) || parts[idx] || { head: "", body: "" };
    return {
      problem: find(/problem|đề/i, 0),
      answer: find(/answer|đáp|kết quả|trả lời/i, 1),
      solution: find(/solution|lời giải|bài làm|cách giải/i, 2)
    };
  }
  // ---------- long display formulas: break them into lines instead of shrinking them (2.14.1) ----------
  // Splits at top-level + and − (and after the first relation), packs the terms into lines of about maxLen
  // characters of TeX, and returns an aligned block; null when there is nothing to split.
  function pdfSplitTex(tex, maxLen) {
    if (/\\begin\{|\\\\/.test(tex)) return null;
    const cuts = [];
    let depth = 0, rel = -1;
    for (let i = 0; i < tex.length; i++) {
      const ch = tex[i];
      if (ch === "\\" && (tex[i + 1] === "{" || tex[i + 1] === "}")) { i++; continue; }
      if (ch === "{" || ch === "(" || ch === "[") depth++;
      else if (ch === "}" || ch === ")" || ch === "]") depth--;
      else if (ch === "\\" && /^\\(left|bigl|Bigl|biggl)/.test(tex.slice(i))) depth++;
      else if (ch === "\\" && /^\\(right|bigr|Bigr|biggr)/.test(tex.slice(i))) depth--;
      if (depth !== 0) continue;
      if (rel < 0 && (ch === "=" || tex.startsWith("\\ge", i) || tex.startsWith("\\le", i) || ch === "<" || ch === ">")) { rel = i; continue; }
      if ((ch === "+" || ch === "-") && i > 0) {
        const before = tex.slice(0, i).trimEnd();
        if (!before || /[=+\-({\^_,]$/.test(before) || /\\(ge|le|geq|leq|cdot|times)$/.test(before)) continue;   // unary sign
        cuts.push(i);
      }
    }
    if (cuts.length < 2) return null;
    const pieces = []; let start = 0;
    cuts.forEach((c) => { pieces.push(tex.slice(start, c)); start = c; });
    pieces.push(tex.slice(start));
    const lines = []; let cur = "";
    pieces.forEach((pc) => {
      if (cur && (cur + pc).length > maxLen) { lines.push(cur); cur = pc; } else cur += pc;
    });
    if (cur) lines.push(cur);
    if (lines.length < 2) return null;
    // the first line keeps the left side and the relation; the others start under the right side
    let first = lines[0], lead = "";
    if (rel >= 0 && rel < lines[0].length) {
      const relEnd = tex.slice(rel).match(/^(=|\\geq?|\\leq?|<|>)/)[0].length + rel;
      // "P_3 &= 192c^7 + …" and the next lines start under the right side
      lead = lines[0].slice(0, rel) + "&" + lines[0].slice(rel, relEnd); first = lines[0].slice(relEnd);
      return "\\begin{aligned}" + lead + " " + first + lines.slice(1).map((l) => " \\\\ &\\quad " + l.trim()).join("") + "\\end{aligned}";
    }
    return "\\begin{aligned}&" + first + lines.slice(1).map((l) => " \\\\ &\\quad " + l.trim()).join("") + "\\end{aligned}";
  }
  async function pdfBreakWideMath(sheet) {
    if (!(window.MathJax && MathJax.startup && MathJax.startup.document && MathJax.tex2svgPromise)) return;
    let items = [];
    try { items = Array.from(MathJax.startup.document.getMathItemsWithin(sheet)); } catch (e) { return; }
    for (const it of items) {
      const box = it.typesetRoot;
      if (!it.display || !box || !box.isConnected) continue;
      const svg = box.querySelector("svg"); if (!svg) continue;
      const avail = (box.parentElement || sheet).clientWidth || 720;
      const old = svg.style.maxWidth; svg.style.maxWidth = "none";
      const w = svg.getBoundingClientRect().width;
      svg.style.maxWidth = old;
      if (w <= avail * 1.02) continue;
      const tex = String(it.math || "");
      // characters per line in proportion to how much too wide it is
      const split = pdfSplitTex(tex, Math.max(30, Math.floor(tex.length * avail / w * 0.9)));
      let target = box;
      if (split) {
        try {
          const node = await MathJax.tex2svgPromise(split, { display: true });
          box.replaceWith(node); target = node;
        } catch (e) { /* keep the original */ }
      }
      pdfFitWidth(target, avail);   // nothing to split, or still too wide: smaller, same shape
    }
  }
  function pdfFitWidth(box, avail) {
    const svg = box && box.querySelector("svg"); if (!svg) return;
    svg.style.maxWidth = "none";
    const r = svg.getBoundingClientRect(), vb = svg.viewBox && svg.viewBox.baseVal;
    if (r.width <= avail * 1.02 || !vb || !vb.width) return;
    svg.style.width = avail + "px";
    svg.style.height = (avail * vb.height / vb.width) + "px";
  }
  function svgToImg(svg, extraDefsRoot) {
    const r0 = svg.getBoundingClientRect();
    if (!r0.width || !r0.height) return;
    // 2.14.1: a formula wider than the page used to be squeezed (max-width shrank the width, the height stayed):
    // keep the SVG's own aspect ratio, scaling both directions together
    let r = { width: r0.width, height: r0.height };
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (vb && vb.width && vb.height) {
      const want = r0.width * vb.height / vb.width;
      if (Math.abs(want - r0.height) > 0.5) r = { width: r0.width, height: want };
    }
    const clone = svg.cloneNode(true);
    // MathJax keeps glyph shapes in one shared cache; copy the ones this formula uses into it
    const ids = new Set();
    clone.querySelectorAll("use").forEach((u) => {
      const h = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
      if (h.startsWith("#")) ids.add(h.slice(1));
    });
    if (ids.size) {
      const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
      ids.forEach((id) => { const d = document.getElementById(id); if (d) defs.appendChild(d.cloneNode(true)); });
      defs.setAttribute("data-export", "1");
      clone.insertBefore(defs, clone.firstChild);
    }
    // stylesheet rules don't reach an <img>, so copy the computed look onto each element
    const src = [svg, ...svg.querySelectorAll("*")], dst = [clone, ...clone.querySelectorAll("*")].filter((n) => !(n.closest && n.closest("defs[data-export]")));
    src.forEach((n, i) => {
      const d = dst[i]; if (!d || !d.setAttribute) return;
      const cs = getComputedStyle(n);
      ["stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "paint-order", "fill", "opacity", "font-size", "font-family", "font-weight"].forEach((k) => {
        const v = cs.getPropertyValue(k);
        if (v && v !== "normal") d.style.setProperty(k, v);
      });
    });
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    clone.setAttribute("width", r.width);
    clone.setAttribute("height", r.height);
    clone.style.color = "#111";
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    img.width = r.width; img.height = r.height;
    img.style.width = r.width + "px"; img.style.height = r.height + "px";
    img.style.verticalAlign = getComputedStyle(svg).verticalAlign;
    svg.replaceWith(img);
    return new Promise((res) => { if (img.complete) res(); else { img.onload = res; img.onerror = res; } });
  }
  // ---------- turning a laid-out sheet into PDF pages (shared by the solution PDF and the grading reports) ----------
  // The sheet is an off-screen .pdfsheet in the page. Its formulas are typeset and every SVG becomes an image,
  // so html2canvas draws them exactly.
  async function pdfPrepareSheet(sheet) {
    if (window.__mjReady && window.MathJax && MathJax.typesetPromise) await MathJax.typesetPromise([sheet]);
    // the same size of math on every device (no phone shrinking or scrolling boxes)
    sheet.querySelectorAll("mjx-container").forEach((c) => { c.style.fontSize = ""; c.classList.remove("mjx-wide", "scrolls"); });
    await pdfBreakWideMath(sheet);
    // the hidden copy of each formula for screen readers must not be drawn, nor the figure controls
    sheet.querySelectorAll("mjx-assistive-mml, .fig-ctl, .fig-how, .geo-halo, .geo-lens, .geo-lens-src, .geo-lens-ring, .geo-lens-tag").forEach((n) => n.remove());
    sheet.querySelectorAll("figcaption").forEach((fc) => { fc.textContent = fc.textContent.replace(/\s*·\s*$/, ""); });
    // lines separated by <br> become separate blocks, so pages break between lines
    sheet.querySelectorAll(".md p").forEach((pEl) => {
      if (!pEl.querySelector("br")) return;
      const frag = document.createDocumentFragment();
      let cur = document.createElement("div"); cur.className = "pdf-ln";
      [...pEl.childNodes].forEach((n) => {
        if (n.nodeName === "BR") { frag.appendChild(cur); cur = document.createElement("div"); cur.className = "pdf-ln"; }
        else cur.appendChild(n);
      });
      frag.appendChild(cur);
      pEl.replaceWith(frag);
    });
    sheet.querySelectorAll(".pdf-ln").forEach((d) => { if (!d.textContent.trim() && !d.querySelector("mjx-container, img, svg")) d.remove(); });
    await Promise.all([...sheet.querySelectorAll("svg")].filter((g) => !g.closest("defs") && !(g.parentElement && g.parentElement.closest("svg"))).map((g) => svgToImg(g)));
  }
  const PDF_PAGE = { PW: 210, PH: 297, M: 16 };
  function pdfNew() { const { jsPDF } = window.jspdf; const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" }); pdf.__used = 0; return pdf; }
  // Pages are filled with whole blocks (top-level items and the children of each Markdown box), then each page
  // is captured on its own, so no line is ever cut. The sheet starts on a fresh page. Returns pages and blocks.
  async function pdfAddSheet(pdf, sheet) {
    const { PW, PH, M } = PDF_PAGE, CW = PW - 2 * M, k = CW / 720, SC = 2;
    const blocks = [];
    [...sheet.children].forEach((c) => { if (c.classList.contains("md")) blocks.push(...c.children); else blocks.push(c); });
    // a block inside a Markdown box keeps that box's classes when the box is split across pages
    const info = blocks.map((b) => ({ el: b, inMd: !!(b.parentElement && b.parentElement.classList.contains("md")), box: b.parentElement, r: b.getBoundingClientRect() })).filter((x) => x.r.height);
    const pagePx = (PH - 2 * M) / k;
    const pages = [];
    let cur = [], top = null;
    info.forEach((x) => {
      if (top === null) top = x.r.top;
      if (cur.length && x.r.bottom - top > pagePx) { pages.push(cur); cur = []; top = x.r.top; }
      cur.push(x);
    });
    if (cur.length) pages.push(cur);
    const ignore = (n) => n.tagName !== "STYLE" && n.tagName !== "HEAD" && n.tagName !== "LINK" && !n.classList?.contains("pdfpage") && !n.closest?.(".pdfpage") && !n.querySelector?.(".pdfpage");
    for (let i = 0; i < pages.length; i++) {
      const page = document.createElement("div");
      page.className = sheet.className + " pdfpage";
      let wrapMd = null;
      pages[i].forEach((x) => {
        if (x.inMd) { if (!wrapMd || wrapMd.__box !== x.box) { wrapMd = document.createElement("div"); wrapMd.className = x.box.className; wrapMd.__box = x.box; page.appendChild(wrapMd); } wrapMd.appendChild(x.el); }
        else { wrapMd = null; page.appendChild(x.el); }
      });
      document.body.appendChild(page);
      const canvas = await html2canvas(page, { scale: SC, backgroundColor: "#ffffff", logging: false, useCORS: true, ignoreElements: ignore,
        onclone: (doc) => { [doc.documentElement, doc.body].forEach((n) => { n.style.background = "#fff"; n.style.backgroundImage = "none"; }); } });
      const hmm = page.getBoundingClientRect().height * k;
      page.remove();
      if (pdf.__used) pdf.addPage();
      pdf.__used++;
      const f = Math.min(1, (PH - 2 * M) / Math.max(hmm, 1));
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", M, M, CW * f, hmm * f);
    }
    return { pages: pages.length, blocks: blocks.length };
  }
  // Page numbers: "3 / 5" for one document; for several documents in one file (a class of reports), each
  // part is numbered on its own after its label: "Nguyễn An · 1 / 2".
  // jsPDF's built-in font has no Vietnamese letters, so a footer with a label is drawn by the browser onto a
  // small picture and placed as an image, like the rest of the page; plain numbers stay PDF text.
  function pdfFooterImage(text) {
    const S = 12, fontMm = 3.175, padMm = 1; // 12 px per mm; 9 pt = 3.175 mm
    const font = "400 " + Math.round(fontMm * S) + "px " + (getComputedStyle(document.body).fontFamily || "sans-serif");
    const c = document.createElement("canvas"), g = c.getContext("2d");
    g.font = font;
    const wMm = g.measureText(text).width / S + 2 * padMm, hMm = fontMm * 1.5;
    c.width = Math.ceil(wMm * S); c.height = Math.ceil(hMm * S);
    g.font = font; g.fillStyle = "rgb(120,120,120)"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillText(text, c.width / 2, Math.round(fontMm * 1.1 * S));
    return { data: c.toDataURL("image/png"), wMm, hMm, baseMm: fontMm * 1.1 };
  }
  function pdfNumberPages(pdf, parts) {
    const { PW, PH } = PDF_PAGE;
    const all = parts && parts.length ? parts : [{ from: 1, count: pdf.getNumberOfPages(), label: "" }];
    all.forEach((p) => {
      for (let i = 0; i < p.count; i++) {
        pdf.setPage(p.from + i);
        const num = (i + 1) + " / " + p.count;
        if (p.label) {
          const im = pdfFooterImage(p.label + "  ·  " + num);
          pdf.addImage(im.data, "PNG", PW / 2 - im.wMm / 2, PH - 8 - im.baseMm, im.wMm, im.hMm);
        } else { pdf.setFontSize(9); pdf.setTextColor(120); pdf.text(num, PW / 2, PH - 8, { align: "center" }); }
      }
    });
  }
  // jsPDF's built-in font has no Vietnamese letters: labels drawn as PDF text lose their accents
  function pdfAscii(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^\x20-\x7e]/g, ""); }
  function pdfSlug(s, dflt) { return pdfAscii(s).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || dflt; }
  async function pdfSave(pdf, fname, vi) {
    if (downloads) {
      try { await downloads.save({ filename: fname, data: pdf.output("blob") }); }
      catch (e) {
        const code = e && e.code;
        if (code !== "declined") throw new Error(code === "rate_limited" ? (vi ? "Đang có một hộp thoại tải khác, thử lại sau giây lát." : "Another save prompt is open; try again in a moment.") : (e && e.message) || String(code));
      }
    } else {
      pdf.save(fname); // outside claude.ai the browser downloads it directly
    }
  }
  async function downloadPdf(R) {
    if (!R || !R.ctx.solution) return;
    const vi = isVi(R), exam = !!R.ctx.examStyle;
    const btn = el.pdfBtn, label = btn.textContent;
    btn.disabled = true; btn.textContent = vi ? "Đang tạo PDF…" : "Making the PDF…";
    const sheet = document.createElement("div");
    sheet.className = "pdfsheet";
    try {
      await Promise.all(PDF_LIBS.map(loadScript));
      const sec = solutionSections(R.ctx.solution);
      const strip = (t) => String(t || "").split("\n").filter((l) => !/^\s*>/.test(l)).join("\n");
      const addEl = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; sheet.appendChild(d); return d; };
      const addMd = (md, opts) => { const d = document.createElement("div"); d.className = "md"; d.innerHTML = mdToHtml(md, false, opts); hydrateFigures(d, opts.caption); sheet.appendChild(d); return d; };
      const title = String(R.title || "").replace(/\$[^$]*\$/g, (m) => m);
      addEl("pdf-title", vi ? (exam ? "BÀI LÀM" : "LỜI GIẢI") : "SOLUTION");
      addEl("pdf-sub", title);
      addEl("pdf-h", vi ? "ĐỀ BÀI" : "PROBLEM");
      addMd(sec.problem.body, exam ? { breaks: true, noBreak: true } : { noBreak: true });
      if (!exam && sec.answer.body.trim()) { addEl("pdf-h", vi ? "ĐÁP SỐ" : "ANSWER"); addMd(sec.answer.body, { noBreak: true }); }
      addEl("pdf-h", vi ? (exam ? "BÀI LÀM" : "LỜI GIẢI") : "SOLUTION");
      addMd(exam ? strip(sec.solution.body) : sec.solution.body, { breaks: exam, noBreak: true, caption: vi ? "Hình vẽ" : "Figure" });
      document.body.appendChild(sheet);
      await pdfPrepareSheet(sheet);
      const pdf = pdfNew();
      const done = await pdfAddSheet(pdf, sheet);
      const n = pdf.getNumberOfPages();
      pdfNumberPages(pdf);
      const fname = (vi ? "bai-lam-" : "solution-") + pdfSlug(R.title, "math") + ".pdf";
      window.__lastPdf = { pages: n, blocks: done.blocks, name: fname };
      await pdfSave(pdf, fname, vi);
    } catch (e) {
      window.__lastPdfError = String(e && e.message || e);
      btn.textContent = vi ? "Không tạo được PDF. Thử lại?" : "Couldn't make the PDF. Try again?";
      btn.disabled = false;
      sheet.remove();
      return;
    }
    sheet.remove();
    btn.disabled = false; btn.textContent = label;
  }
