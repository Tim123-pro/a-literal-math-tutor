  // ---------- teacher's side: assign homework to class, class report, next class set (Job 17) ----------
  function gwAssignHomework(hwSet) {
    if (!hwSet || !Array.isArray(hwSet.items) || !hwSet.items.length) return null;
    const vi = typeof gwVi === "function" ? gwVi() : (typeof uiVi === "function" ? uiVi() : false);
    const items = hwSet.items;
    const questions = items.map((it, i) => ({
      q: String(i + 1),
      label: (vi ? "Câu " : "Q") + (i + 1),
      text: it.q || "",
      topic: it.topic || "",
      mechId: it.mechId || null,
      tag: it.tag || null,
      level: it.level || "apply",
      parts: [{ part: "", marks: Number(it.marks) || 1, text: it.q || "" }]
    }));
    const key = [];
    items.forEach((it, i) => {
      if (Array.isArray(it.guide) && it.guide.length) {
        it.guide.forEach((g) => key.push({ q: String(i + 1), part: "", idea: g.point || "", marks: Number(g.marks) || 1, alternatives: "" }));
      } else {
        key.push({
          q: String(i + 1),
          part: "",
          idea: (it.answer ? ((vi ? "Đáp số: " : "Answer: ") + it.answer + ". ") : "") + (it.solution || it.q || ""),
          marks: Number(it.marks) || 1,
          alternatives: ""
        });
      }
    });
    const solutions = items.map((it, i) => ({
      q: String(i + 1),
      part: "",
      answer: it.answer || "",
      solution: it.solution || "",
      check: it.keyCheck || "checked"
    }));
    const text = items.map((it, i) => (vi ? "Câu " : "Problem ") + (i + 1) + " (" + (it.marks || 1) + (vi ? " điểm): " : " pt): ") + (it.q || "")).join("\n\n");
    const keyText = items.map((it, i) => (vi ? "Câu " : "Problem ") + (i + 1) + ": " + (it.answer ? ("[" + it.answer + "] ") : "") + (it.solution || "")).join("\n\n");

    const test = {
      id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      title: (hwSet.title || (vi ? "Bài tập về nhà" : "Homework")) + (vi ? " (Lớp)" : " (Class)"),
      homeworkId: hwSet.id,
      homeworkSnapshot: hwSet,
      text,
      questions,
      key,
      keySource: "homework",
      keyText,
      solutions,
      students: [],
      geometry: false,
      profileId: (typeof GW !== "undefined" && GW && GW.ws && GW.ws.profileId) || "p0"
    };
    const mount = () => {
      if (typeof GW !== "undefined" && GW) {
        GW.test = test;
        if (typeof gwOpenTests !== "undefined") gwOpenTests.set(test.id, test);
        if (typeof gwSaveTest === "function") gwSaveTest(test);
        if (typeof showPage === "function") showPage("grading");
        if (typeof gwRender === "function") gwRender();
      }
    };
    if (typeof gwLoad === "function" && typeof GW !== "undefined" && GW && !GW.loaded) {
      gwLoad().then(mount, mount);
    } else {
      mount();
    }
    return test;
  }

  var TeacherClass = {
    // Aggregate graded papers in a Grading Works test by mechanic/topic and mistake tag (0 Claude calls)
    classReport(test) {
      if (!test || !Array.isArray(test.students)) {
        return { gradedCount: 0, mechanics: [], mistakes: [], weakStudents: [], classAvgPct: 0 };
      }
      const graded = test.students.filter((st) => st && st.result && Array.isArray(st.result.questions));
      if (!graded.length) {
        return { gradedCount: 0, mechanics: [], mistakes: [], weakStudents: [], classAvgPct: 0 };
      }

      const qMeta = new Map();
      (test.questions || []).forEach((Q) => {
        const topic = Q.topic || Q.label || ("Q" + Q.q);
        qMeta.set(String(Q.q), { topic, mechId: Q.mechId || null, tag: Q.tag || null, text: Q.text || "" });
      });

      const mechMap = new Map(); // topic -> { topic, mechId, got, max, count, weakStudents: Set }
      const mistakeMap = new Map(); // tag -> { tag, count, students: Set, examples: [] }
      const studentStats = [];

      graded.forEach((st) => {
        const tot = Number(st.result.total || 0);
        const mx = Number(st.result.max || 0) || (st.result.questions.reduce((s, qx) => s + (Number(qx.max) || 0), 0)) || 1;
        const pct = Math.round((tot / mx) * 1000) / 10;
        const weakTopics = [];
        const studentTags = new Set();

        (st.result.questions || []).forEach((gq) => {
          const meta = qMeta.get(String(gq.q)) || { topic: "Q" + gq.q, mechId: null, tag: null };
          const qGot = Number(gq.score || 0);
          const qMax = Number(gq.max || 1);
          let rec = mechMap.get(meta.topic);
          if (!rec) {
            rec = { topic: meta.topic, mechId: meta.mechId, got: 0, max: 0, count: 0, weakStudents: new Set() };
            mechMap.set(meta.topic, rec);
          }
          rec.got += qGot;
          rec.max += qMax;
          rec.count += 1;
          if (qMax > 0 && qGot / qMax < 0.6) {
            rec.weakStudents.add(st.name || st.id);
            weakTopics.push({ topic: meta.topic, mechId: meta.mechId, tag: meta.tag, ratio: qGot / qMax });
          }

          // Classify mistakes on this question (supports both question-level and Grading Works part-level mistakes)
          const rawMistakes = (Array.isArray(gq.mistakes) ? gq.mistakes : [])
            .concat((Array.isArray(gq.parts) ? gq.parts : []).reduce((acc, p) => acc.concat(Array.isArray(p.mistakes) ? p.mistakes : []), []));
          rawMistakes.forEach((m) => {
            const txt = (m && (m.what || m.text)) || (typeof m === "string" ? m : "");
            const kind = (m && m.kind) || "";
            let tag = null;
            if (typeof Mistakes !== "undefined" && Mistakes && Mistakes.classifyRule) {
              tag = Mistakes.classifyRule(txt, kind);
            }
            if (!tag && meta.tag) tag = meta.tag;
            if (!tag && txt.trim()) tag = "unjustified_step";
            if (tag) {
              studentTags.add(tag);
              let mr = mistakeMap.get(tag);
              if (!mr) { mr = { tag, count: 0, students: new Set(), examples: [] }; mistakeMap.set(tag, mr); }
              mr.count += 1;
              mr.students.add(st.name || st.id);
              if (txt.trim() && mr.examples.length < 3) mr.examples.push(txt.trim().slice(0, 140));
            }
          });
        });

        studentStats.push({
          id: st.id,
          name: st.name || st.id,
          total: tot,
          max: mx,
          pct,
          weakTopics,
          mistakeTags: [...studentTags]
        });
      });

      const mechanics = [...mechMap.values()].map((r) => ({
        topic: r.topic,
        mechId: r.mechId,
        avgPct: r.max > 0 ? Math.round((r.got / r.max) * 1000) / 10 : 0,
        weakCount: r.weakStudents.size,
        weakStudents: [...r.weakStudents]
      })).sort((a, b) => a.avgPct - b.avgPct || b.weakCount - a.weakCount);

      const mistakes = [...mistakeMap.values()].map((r) => ({
        tag: r.tag,
        count: r.count,
        studentCount: r.students.size,
        students: [...r.students],
        examples: r.examples
      })).sort((a, b) => b.count - a.count || b.studentCount - a.studentCount);

      const classAvgPct = Math.round((studentStats.reduce((s, x) => s + x.pct, 0) / studentStats.length) * 10) / 10;
      const weakStudents = studentStats.filter((s) => s.pct < 65 || s.weakTopics.length >= 2)
        .sort((a, b) => a.pct - b.pct);

      return {
        gradedCount: graded.length,
        classAvgPct,
        mechanics,
        mistakes,
        students: studentStats,
        weakStudents
      };
    },

    // Propose next class homework set (targeting weak class mechanics & mistakes) + individual extra items for weak students
    proposeNextClassHomework(test, opts) {
      const o = opts || {};
      const vi = o.vi !== undefined ? o.vi : (typeof gwVi === "function" ? gwVi() : (typeof uiVi === "function" ? uiVi() : false));
      const report = this.classReport(test);
      const seenQ = new Set();
      (test && test.questions || []).forEach((Q) => seenQ.add(String(Q.text || "").toLowerCase().trim()));

      const classItems = [];
      const addItem = (it) => {
        if (!it || !it.q) return false;
        const k = String(it.q).toLowerCase().trim();
        if (seenQ.has(k)) return false;
        seenQ.add(k);
        classItems.push(it);
        return true;
      };

      // 1. Add targeted mistake drills for top class mistake tags (0 Claude calls, engine-verified seeds!)
      if (typeof Mistakes !== "undefined" && Mistakes) {
        report.mistakes.slice(0, 2).forEach((mk) => {
          const meta = Mistakes.tagMeta(mk.tag);
          if (!meta || !meta.drills) return;
          for (const d of meta.drills) {
            if (addItem({
              bucket: "drill",
              topic: vi ? meta.vi : meta.en,
              tag: mk.tag,
              level: "understand",
              marks: 1,
              q: vi ? d.qVi : d.qEn,
              answer: d.answer,
              solution: vi ? d.solutionVi : d.solutionEn,
              engine: d.engine || null,
              keyCheck: d.engine ? "checked" : "n/a",
              source: "class_mistake_drill"
            })) break;
          }
        });
      }

      // 2. Add review items for the class's weakest mechanics (< 75% avg)
      const weakMechs = report.mechanics.filter((m) => m.avgPct < 75).slice(0, 3);
      const targetMechs = weakMechs.length ? weakMechs : report.mechanics.slice(0, 2);
      targetMechs.forEach((m) => {
        // Prefer stored extra practice from Hub if available
        let added = false;
        if (typeof Hub !== "undefined" && Hub && Hub.mechs) {
          const hm = (m.mechId && Hub.mechs.get(m.mechId)) || (Hub.findByName && Hub.findByName(m.topic));
          if (hm && Array.isArray(hm.extra)) {
            for (const ex of hm.extra) {
              if (addItem({
                bucket: "review",
                topic: m.topic,
                mechId: hm.id,
                level: "apply",
                marks: 1,
                q: ex.q,
                answer: ex.answer || "",
                solution: ex.sol || ex.solution || "",
                engine: ex.engine || null,
                keyCheck: "unchecked",
                source: "hub_extra"
              })) { added = true; break; }
            }
          }
        }
        if (!added && typeof Mistakes !== "undefined" && Mistakes) {
          // Use an additional curated trap drill matching the weak topic or general algebra check
          const fallTag = (report.mistakes[0] && report.mistakes[0].tag) || "unjustified_step";
          const meta = Mistakes.tagMeta(fallTag);
          if (meta && meta.drills) {
            for (const d of meta.drills) {
              if (addItem({
                bucket: "review",
                topic: m.topic,
                tag: fallTag,
                level: "apply",
                marks: 1,
                q: vi ? d.qVi : d.qEn,
                answer: d.answer,
                solution: vi ? d.solutionVi : d.solutionEn,
                engine: d.engine || null,
                keyCheck: d.engine ? "checked" : "n/a",
                source: "class_review"
              })) break;
            }
          }
        }
      });

      // 3. Individual extra items for weak students (2 items each tailored to their own weak tags/topics)
      const individualExtras = report.weakStudents.map((ws) => {
        const extras = [];
        const tags = ws.mistakeTags.length ? ws.mistakeTags : (report.mistakes[0] ? [report.mistakes[0].tag] : ["arithmetic"]);
        if (typeof Mistakes !== "undefined" && Mistakes) {
          tags.slice(0, 2).forEach((tg) => {
            const meta = Mistakes.tagMeta(tg);
            if (!meta || !meta.drills) return;
            const pick = meta.drills[meta.drills.length - 1];
            if (pick) {
              extras.push({
                tag: tg,
                topic: vi ? meta.vi : meta.en,
                rule: vi ? meta.ruleVi : meta.ruleEn,
                q: vi ? pick.qVi : pick.qEn,
                answer: pick.answer,
                solution: vi ? pick.solutionVi : pick.solutionEn,
                engine: pick.engine || null
              });
            }
          });
        }
        return {
          studentId: ws.id,
          studentName: ws.name,
          scorePct: ws.pct,
          weakTopics: ws.weakTopics.map((x) => x.topic),
          mistakeTags: ws.mistakeTags,
          items: extras
        };
      });

      const nextSet = {
        id: "hw-cls-" + Date.now().toString(36),
        title: (vi ? "Bài tập tiếp theo cho lớp — " : "Next class homework — ") + ((test && test.title) || ""),
        minutes: 20,
        dueDate: (typeof Homework !== "undefined" && Homework && Homework._defaultDue) ? Homework._defaultDue() : new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        lang: vi ? "Vietnamese" : "English",
        createdAt: Date.now(),
        items: classItems,
        answers: {},
        fromTestId: test && test.id,
        individualExtras
      };

      if (test) test.nextClassProposal = nextSet;
      return { report, nextSet, individualExtras };
    },

    // Render "Assign homework to class" picker inside Grading Works Section 2
    renderAssignBar(s2, T0) {
      const vi = typeof gwVi === "function" ? gwVi() : false;
      const hwSets = (typeof Homework !== "undefined" && Homework && Array.isArray(Homework.sets)) ? Homework.sets : [];
      if (hwSets.length) {
        const row = gwEl("div", "coach-actions");
        const sel = document.createElement("select");
        sel.id = "gwHwPick";
        hwSets.forEach((s) => {
          const opt = document.createElement("option");
          opt.value = s.id;
          opt.textContent = s.title + " (" + (s.items || []).length + (vi ? " câu)" : " items)");
          sel.appendChild(opt);
        });
        const btn = gwBtn(vi ? "Giao bài tập cho lớp" : "Assign homework to class", "ghost small", () => {
          const chosen = hwSets.find((x) => x.id === sel.value) || hwSets[0];
          if (chosen) gwAssignHomework(chosen);
        });
        btn.id = "gwAssignHwBtn";
        row.append(sel, btn);
        if (T0 && T0.homeworkSnapshot && typeof Homework !== "undefined" && Homework && Homework.downloadWorksheetPdf) {
          const pBtn = gwBtn(vi ? "In phiếu bài tập (PDF)" : "Print worksheet (PDF)", "ghost small", () => Homework.downloadWorksheetPdf(T0.homeworkSnapshot, pBtn));
          pBtn.id = "gwPrintHwPdfBtn";
          row.appendChild(pBtn);
        }
        s2.appendChild(row);
      }
    },

    // Render class report per mechanic & mistake tag + "Next homework for the class" inside Section 3
    renderClassReport(s3, T0) {
      const report = this.classReport(T0);
      if (!report.gradedCount) return;
      const vi = typeof gwVi === "function" ? gwVi() : false;
      const card = gwEl("div", "card gw-class-insights");
      card.id = "gwClassInsights";
      card.appendChild(gwEl("h4", "", vi ? "Báo cáo lớp theo kỹ năng & lỗi hay gặp" : "Class report by mechanic & common mistakes"));

      // Mechanics table
      if (report.mechanics.length) {
        const tb = gwEl("table", "grade-items");
        const hr = gwEl("tr");
        [vi ? "Kỹ năng / Chủ đề" : "Mechanic / Topic", vi ? "Điểm TB" : "Class avg", vi ? "HS còn yếu" : "Weak students"].forEach((t) => hr.appendChild(gwEl("th", "", t)));
        tb.appendChild(hr);
        report.mechanics.forEach((m) => {
          const tr = gwEl("tr");
          tr.appendChild(gwEl("td", "", m.topic));
          tr.appendChild(gwEl("td", m.avgPct < 60 ? "gi-mark none" : (m.avgPct < 80 ? "gi-mark part" : "gi-mark full"), m.avgPct + "%"));
          tr.appendChild(gwEl("td", "", m.weakCount ? (m.weakCount + " (" + m.weakStudents.join(", ") + ")") : "0"));
          tb.appendChild(tr);
        });
        card.appendChild(tb);
      }

      // Mistake tags summary
      if (report.mistakes.length) {
        const mp = gwEl("p", "footnote");
        const tagsTxt = report.mistakes.slice(0, 5).map((m) => {
          const lbl = (typeof Mistakes !== "undefined" && Mistakes && Mistakes.tagLabel) ? Mistakes.tagLabel(m.tag, vi) : m.tag;
          return lbl + " (" + m.count + (vi ? " lần, " : "×, ") + m.studentCount + (vi ? " HS)" : " students)");
        }).join(" · ");
        mp.textContent = (vi ? "Lỗi cả lớp hay gặp: " : "Top class mistakes: ") + tagsTxt;
        card.appendChild(mp);
      }

      const act = gwEl("div", "coach-actions");
      const nextBtn = gwBtn(vi ? "Bài tập tiếp theo cho lớp" : "Next homework for the class", "primary small", () => {
        this.proposeNextClassHomework(T0, { vi });
        if (typeof gwSaveTest === "function") gwSaveTest(T0);
        if (typeof gwRender === "function") gwRender();
      });
      nextBtn.id = "gwNextClassHwBtn";
      act.appendChild(nextBtn);
      card.appendChild(act);

      // Proposed next class set + per-student individual extras
      if (T0.nextClassProposal) {
        const prop = T0.nextClassProposal;
        const box = gwEl("div", "card gw-next-proposal");
        box.id = "gwClassNextBox";
        box.appendChild(gwEl("strong", "", (vi ? "Đề xuất cho cả lớp: " : "Proposed class set: ") + prop.title + " (" + (prop.items || []).length + (vi ? " câu)" : " items)")));
        const ol = document.createElement("ol");
        (prop.items || []).forEach((it) => {
          const li = document.createElement("li");
          li.textContent = "[" + (it.topic || "") + "] " + (it.q || "");
          ol.appendChild(li);
        });
        box.appendChild(ol);

        if (prop.individualExtras && prop.individualExtras.length) {
          box.appendChild(gwEl("p", "footnote", vi ? "Bài bổ trợ riêng cho học sinh còn yếu:" : "Individual extra items for weak students:"));
          prop.individualExtras.forEach((ie) => {
            const d = gwEl("div", "footnote");
            d.textContent = "• " + ie.studentName + " (" + ie.scorePct + "%): " + (ie.items.map((x) => "[" + x.topic + "] " + x.q).join(" | ") || (vi ? "Ôn lại các câu còn sai." : "Review missed items."));
            box.appendChild(d);
          });
        }

        const useRow = gwEl("div", "coach-actions");
        const assignNext = gwBtn(vi ? "Giao bộ này cho lớp ngay" : "Assign this next set to class", "ghost small", () => {
          if (typeof Homework !== "undefined" && Homework && Array.isArray(Homework.sets)) {
            Homework.sets = [prop].concat(Homework.sets.filter((x) => x.id !== prop.id)).slice(0, Homework.MAX_SETS);
            Homework.saveSoon();
          }
          gwAssignHomework(prop);
        });
        assignNext.id = "gwAssignNextSetBtn";
        useRow.appendChild(assignNext);
        box.appendChild(useRow);
        card.appendChild(box);
      }

      s3.appendChild(card);
    }
  };
