  // ---------- pipeline stages ----------
  function collectResults(payload) {
    const out = [], seen = new Set();
    (function walk(v, depth) {
      if (!v || depth > 6) return;
      if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
      if (typeof v !== "object") return;
      if (typeof v.url === "string" && /^https?:\/\//.test(v.url)) {
        if (!seen.has(v.url)) {
          seen.add(v.url);
          const ex = Array.isArray(v.excerpts) ? v.excerpts.join("\n") : (v.excerpt || v.snippet || v.content || v.text || v.description || "");
          out.push({ url: v.url, title: String(v.title || v.name || v.url), text: String(ex) });
        }
        return;
      }
      for (const k in v) walk(v[k], depth + 1);
    })(payload, 0);
    return out;
  }
  function renderSourceGroups(groups) {
    el.sourcesBox.innerHTML = "";
    groups.forEach((g) => {
      const h = document.createElement("p");
      h.className = "footnote";
      h.innerHTML = "<strong></strong> ";
      h.firstChild.textContent = g.title;
      h.appendChild(document.createTextNode(g.note || ""));
      el.sourcesBox.appendChild(h);
      if (!g.results || !g.results.length) return;
      const ol = document.createElement("ol");
      ol.className = "sources";
      g.results.forEach((r) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = r.title.slice(0, 140);
        const d = document.createElement("span"); d.className = "dom";
        try { d.textContent = new URL(r.url).hostname.replace(/^www\./, ""); } catch (e) { d.textContent = ""; }
        li.append(a, d); ol.appendChild(li);
      });
      el.sourcesBox.appendChild(ol);
    });
  }
  function renderSources(list, note) { renderSourceGroups([{ title: "Web sources.", note, results: list }]); }

  async function searchWeb(objective, queries, signal, modelId) {
    const input = { objective, search_queries: queries, session_id: SESSION, model_name: modelId && modelId !== "inherit" ? modelId : (Platform.name === "claude" ? "claude" : "gemini") };
    const searcher = Platform.search;
    if (!searcher || typeof searcher.call !== "function") return { error: "Web search isn't available here.", results: [], text: "" };
    let res = null;
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try {
        res = await searcher.call(input, { signal });
      } catch (e) {
        if (e && e.code === "cancelled") throw { code: "cancelled" };
        if (e && e.retryable && attempt === 0) { await sleep((e.retryAfterMs || 1500) + Math.random() * 800); continue; }
        return { error: webErrorCopy(e), results: [], text: "" };
      }
    }
    if (!res) return { error: "The search didn't answer.", results: [], text: "" };
    let results = collectResults(res.payload);
    let text;
    if (results.length) {
      results = results.slice(0, 8);
      text = results.map((r, i) => "[" + (i + 1) + "] " + r.title + "\n" + r.url + "\n" + r.text.slice(0, 2400)).join("\n\n");
    } else {
      const raw = typeof res.payload === "string" ? res.payload : (res.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      text = String(raw || "");
      results = [...new Set((text.match(/https?:\/\/[^\s)"'\]]+/g) || []))].slice(0, 8).map((u) => ({ url: u, title: u, text: "" }));
    }
    return { results, text: text.slice(0, 16000).trim(), queries };
  }

  function showVerdict(v, label) {
    setMD(el.checksBox, v.checks || "_The checker didn't list its checks._");
    const none = !v.issues || /^none\.?$/i.test(v.issues.trim());
    el.issuesBox.className = "md issues" + (none ? " none" : "");
    setMD(el.issuesBox, none ? "None found." : (label ? "**" + label + "**\n\n" : "") + v.issues);
  }

  function showRaw(text) {
    el.rawBox.hidden = false;
    el.rawBox.innerHTML = "<details><summary>Show what " + BRAND + " returned</summary><pre></pre></details>";
    el.rawBox.querySelector("pre").textContent = text;
  }

  async function gradeAnswer(p, ta, out, btn) {
    const ans = ta.value.trim();
    if (!ans) { out.textContent = "Write your answer first."; return; }
    if (!sample) { out.textContent = "Checking needs " + BRAND + ", which isn't available here."; return; }
    btn.disabled = true; btn.textContent = "Checking…";
    out.textContent = "Thinking…";
    try {
      const { text } = await sample(gradePrompt(p, ans, LANGS[el.lang.value] || "English"), lightOpts({
        effort: "medium",
        onText: ({ text }) => { out.textContent = text; }
      }));
      setMD(out, text);
    } catch (e) {
      out.textContent = errorCopy(e).replace(" What finished is kept; press Build my path to try again.", " Try again.");
    } finally {
      btn.disabled = false; btn.textContent = "Check with " + BRAND;
    }
  }

  async function morePractice(step, t, s, list, btn, statusEl) {
    if (!sample) return;
    btn.disabled = true;
    statusEl.textContent = "Writing a new problem…";
    try {
      const ctx = Object.assign({ lang: LANGS[el.lang.value] || "English" }, current, { lang: current.lang || LANGS[el.lang.value] || "English" });
      const { text } = await sample(morePrompt(ctx, step, t, s), lightOpts({ effort: "medium", cache: false }));
      const p = parsePractices(text)[0];
      if (!p) { statusEl.textContent = "That didn't come back in the right format. Try again."; return; }
      p.extra = true;
      step.practice = step.practice || [];
      step.practice.push(p);
      const li = practiceItem(p, step.practice.length - 1);
      list.appendChild(li);
      saveRunSoon(selRun);
      statusEl.textContent = "";
      li.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    } catch (e) {
      statusEl.textContent = errorCopy(e).replace(" What finished is kept; press Build my path to try again.", " Try again.");
    } finally {
      btn.disabled = false;
    }
  }

