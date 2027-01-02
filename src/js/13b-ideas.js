  // ---------- "how to find the idea" cards (T4): what to try first, when to switch (src/data/idea-cards.json, 0 Claude calls) ----------
  // One card: { id, geo, topics (ids of topic-map.json), cue / not (regex on the lower-case text), raw (regex on the text
  // as written), vi / en: { name, first: [...], change: [...] } }. Order in the file = priority. A card speaks about a KIND
  // of problem and never about the answer, so reading one is not counted as a hint. A wrong guess is harmless: the student
  // can pick another kind.
  var IdeaCards = {
    list: null,
    seen: new Map(),   // key of the place -> { open, id }: what the student opened and picked, for this visit
    load() {
      if (this.list) return this.list;
      let a = [];
      try { const n = q("#idea-cards"); if (n && n.textContent) a = JSON.parse(n.textContent); } catch (e) { a = []; }
      return this.use(a);
    },
    use(a) {
      this.list = (Array.isArray(a) ? a : []).map((c) => Object.assign({}, c, { re: new RegExp(c.cue), no: c.not ? new RegExp(c.not) : null, rx: c.raw ? new RegExp(c.raw) : null }));
      return this.list;
    },
    _hit(c, text) { const low = text.toLowerCase(); return (c.re.test(low) || !!(c.rx && c.rx.test(text))) && !(c.no && c.no.test(low)); },
    // The best card for a problem, or null. geo: true / false when the page already knows
    pick(text, geo) {
      const s = String(text || "").normalize("NFC");
      if (!s.trim()) return null;
      const isGeo = geo == null ? GEO_WORDS.test(s) : geo;
      const cards = this.load().filter((c) => !!c.geo === !!isGeo);
      if (!isGeo) return cards.find((c) => this._hit(c, s)) || null;
      // Geometry: the last question is usually the hard one, so read what is asked from the end
      const asks = s.split(/(?=chứng minh|chứng tỏ|\bcmr\b|\bprove\b|\bshow\b|\bfind\b|\btìm\b|\btính\b)/i).slice(1).reverse().concat([s]);
      for (const a of asks) { const c = cards.find((x) => x.cue !== "." && this._hit(x, a)); if (c) return c; }
      return cards[cards.length - 1] || null;
    },
    // A closed fold with the card; null when no kind fits. o: { text, geo, key, vi }
    node(o) {
      const best = this.pick(o.text, o.geo);
      if (!best) return null;
      const st = this.seen.get(o.key) || {};
      const vi = o.vi;
      const det = document.createElement("details");
      det.className = "fold idea-card";
      det.open = !!st.open;
      const sum = document.createElement("summary");
      sum.textContent = vi ? "Cách tìm ý: thử gì trước, khi nào đổi hướng" : "How to find the idea: what to try first, when to switch";
      const row = document.createElement("label");
      row.className = "footnote";
      row.textContent = (vi ? "Dạng bài: " : "Kind of problem: ");
      const sel = document.createElement("select");
      sel.dataset.act = "idea-kind";
      this.list.forEach((c) => { const op = document.createElement("option"); op.value = c.id; op.textContent = c[vi ? "vi" : "en"].name; sel.appendChild(op); });
      sel.value = this.list.some((c) => c.id === st.id) ? st.id : best.id;
      row.appendChild(sel);
      const body = document.createElement("div");
      body.className = "md";
      const fill = () => {
        const c = this.list.find((x) => x.id === sel.value)[vi ? "vi" : "en"];
        setMD(body, "**" + (vi ? "Thử trước, theo thứ tự" : "Try first, in this order") + "**\n\n" + c.first.map((x, i) => (i + 1) + ". " + x).join("\n") +
          "\n\n**" + (vi ? "Đổi hướng khi" : "Switch when") + "**\n\n" + c.change.map((x) => "- " + x).join("\n") +
          "\n\n" + (vi ? "Lâu lâu dừng lại hỏi: mình đang tính gì, để làm gì? Không trả lời được thì ghi lại điều đã có rồi thử ý tiếp theo." : "Stop now and then and ask: what am I working out, and what for? If you can't say, note what you have and try the next idea."));
      };
      const keep = () => this.seen.set(o.key, { open: det.open, id: sel.value });
      let filled = false;
      const show = () => { if (det.open && !filled) { filled = true; fill(); } };
      det.addEventListener("toggle", () => { show(); keep(); });
      sel.addEventListener("change", () => { fill(); keep(); });
      det.append(sum, row, body);
      show();
      return det;
    }
  };
