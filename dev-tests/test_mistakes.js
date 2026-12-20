#!/usr/bin/env node
// Unit tests for Job 14: Mistake log taxonomy, rule-first precision/recall, batched fallback, and targeted drills.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const learnerSrc = fs.readFileSync(path.join(ROOT, "src/js/22-learner.js"), "utf8");
const mistakesSrc = fs.readFileSync(path.join(ROOT, "src/js/24-mistakes.js"), "utf8");

function makeEnv(extra = {}) {
  const kv = new Map();
  const Store = {
    mode: "db",
    async readKV(k) { return kv.has(k) ? { ok: true, v: kv.get(k) } : { ok: false }; },
    setKV(k, v) { kv.set(k, v); }
  };
  const Hub = {
    mechs: new Map(),
    norm(s) {
      return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .toLowerCase().replace(/[^a-z0-9>=≤!=]+/g, " ").trim();
    },
    findByName() { return null; }
  };
  const KBPrereqs = { load: () => ({}), resolveId: () => null };
  const byteSize = (o) => Buffer.byteLength(JSON.stringify(o), "utf8");
  const uiVi = () => !!extra.vi;
  const parseJsonTag = (txt, name) => {
    const m = String(txt || "").match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`, "i"));
    try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
  };
  const fn = new Function("Store", "Hub", "KBPrereqs", "byteSize", "uiVi", "parseJsonTag", "Variants", "ALG",
    learnerSrc + "\n" + mistakesSrc + "\nreturn { Learner, Mistakes };");
  return fn(Store, Hub, KBPrereqs, byteSize, uiVi, parseJsonTag, extra.Variants, extra.ALG);
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

// 30 seeded VI + EN mistakes (3 per tag across all 10 taxonomy tags)
const LABELED = [
  // delta_before_vieta
  { text: "Áp dụng hệ thức Vi-ét mà chưa xét điều kiện Δ >= 0.", kind: "logic", truth: "delta_before_vieta" },
  { text: "Used Vieta's formulas without checking the discriminant >= 0 for real roots.", kind: "logic", truth: "delta_before_vieta" },
  { text: "Quên xét biệt thức delta >= 0 trước khi dùng Vi-ét tính x1^2 + x2^2.", kind: "", truth: "delta_before_vieta" },
  // ineq_sign_flip
  { text: "Nhân hai vế bất đẳng thức với biểu thức âm nhưng không đổi chiều.", kind: "mechanism", truth: "ineq_sign_flip" },
  { text: "Forgot to flip the inequality sign when multiplying by -2.", kind: "mechanism", truth: "ineq_sign_flip" },
  { text: "Chia bất đẳng thức cho x mà chưa xét dấu âm dương nên sai chiều.", kind: "", truth: "ineq_sign_flip" },
  // equality_case
  { text: "Tìm được GTNN là 6 nhưng thiếu dấu bằng xảy ra khi nào.", kind: "logic", truth: "equality_case" },
  { text: "Applied AM-GM correctly but missing equality case verification.", kind: "logic", truth: "equality_case" },
  { text: "Không chỉ ra dấu bằng đạt được tại giá trị cụ thể nào của x.", kind: "", truth: "equality_case" },
  // domain_condition
  { text: "Quên đặt ĐKXĐ x >= 0 nên không loại nghiệm ngoại lai x = -1.", kind: "logic", truth: "domain_condition" },
  { text: "Missing domain restriction for the denominator and kept extraneous root.", kind: "logic", truth: "domain_condition" },
  { text: "Không đặt điều kiện xác định cho biểu thức dưới căn.", kind: "", truth: "domain_condition" },
  // missing_case
  { text: "Chia cả hai vế cho x nên bỏ sót trường hợp x = 0.", kind: "missing case", truth: "missing_case" },
  { text: "Missed a case when the leading coefficient a = 0.", kind: "missing case", truth: "missing_case" },
  { text: "Thiếu trường hợp nghiệm âm khi phá giá trị tuyệt đối.", kind: "", truth: "missing_case" },
  // circular
  { text: "Lập luận vòng tròn: giả sử điều cần chứng minh rồi suy ra điều đúng.", kind: "logic", truth: "circular" },
  { text: "Circular argument: assumed what was to be proved and deduced 1 = 1.", kind: "logic", truth: "circular" },
  { text: "Dùng điều cần chứng minh để suy ngược chiều suy ra (a-b)^2 >= 0.", kind: "", truth: "circular" },
  // figure_only
  { text: "Ngộ nhận hình vẽ: nhìn hình rồi kết luận ba điểm thẳng hàng.", kind: "logic", truth: "figure_only" },
  { text: "Figure-only argument: read perpendicularity straight from the diagram.", kind: "logic", truth: "figure_only" },
  { text: "Chỉ đúng trong hình vẽ đặc biệt, không chứng minh tứ giác nội tiếp.", kind: "", truth: "figure_only" },
  // unjustified_step
  { text: "Nhảy bước trực tiếp sang bất đẳng thức mà chưa chứng minh.", kind: "logic", truth: "unjustified_step" },
  { text: "Unjustified step: leapt to the final bound without proof.", kind: "logic", truth: "unjustified_step" },
  { text: "Thiếu giải thích và không nêu lý do cho bước suy ra này.", kind: "", truth: "unjustified_step" },
  // arithmetic
  { text: "Khai triển sai dấu khi nhân -3(2 - x) thành -6 - 3x.", kind: "calculation", truth: "arithmetic" },
  { text: "Arithmetic sign error when combining like terms.", kind: "calculation", truth: "arithmetic" },
  { text: "Tính nhầm 5^2 + 12^2 thành 159.", kind: "", truth: "arithmetic" },
  // notation
  { text: "Sai ký hiệu tập nghiệm: viết khoảng (-3, 3) thay vì tập hợp {-3, 3}.", kind: "notation", truth: "notation" },
  { text: "Wrong variable name and inconsistent interval notation.", kind: "notation", truth: "notation" },
  { text: "Trình bày sai dấu ngoặc khi viết -3^2 thay cho (-3)^2.", kind: "", truth: "notation" }
];

(async () => {
  const { Learner, Mistakes } = makeEnv({ vi: true });

  ok("taxonomy has all 10 required tags", Mistakes.TAXONOMY.length === 10);

  // 1. Evaluate rule-first precision & recall on the 30 labeled VI/EN mistakes with 0 Claude calls
  let claudeCalls = 0;
  const mockClaude = async () => { claudeCalls++; return { text: '<tags>[]</tags>' }; };
  const classified = await Mistakes.classifyBatch(LABELED, "Vietnamese", mockClaude);

  const tp = {}, fp = {}, fn = {};
  Mistakes.TAXONOMY.forEach((t) => { tp[t.id] = 0; fp[t.id] = 0; fn[t.id] = 0; });
  let correct = 0;
  classified.forEach((c, i) => {
    const truth = LABELED[i].truth;
    if (c.tag === truth) { correct++; tp[truth]++; }
    else { console.log("  MISS:", i, "truth=" + truth, "got=" + c.tag, "byRule=" + c.byRule, "|", LABELED[i].text); if (fp[c.tag] !== undefined) fp[c.tag]++; fn[truth]++; }
  });
  const tags = Mistakes.TAXONOMY.map((t) => t.id);
  const macroP = tags.reduce((s, t) => s + (tp[t] + fp[t] ? tp[t] / (tp[t] + fp[t]) : 1), 0) / tags.length;
  const macroR = tags.reduce((s, t) => s + (tp[t] + fn[t] ? tp[t] / (tp[t] + fn[t]) : 1), 0) / tags.length;
  console.log(`METRICS rule_accuracy=${correct}/${LABELED.length} macro_precision=${(macroP * 100).toFixed(1)}% macro_recall=${(macroR * 100).toFixed(1)}% claude_calls=${claudeCalls}`);
  ok("0 Claude calls when rules map all 30 seeded mistakes", claudeCalls === 0, `calls=${claudeCalls}`);
  ok("rule precision >= 90%", macroP >= 0.90, `${(macroP * 100).toFixed(1)}%`);
  ok("rule recall >= 90%", macroR >= 0.90, `${(macroR * 100).toFixed(1)}%`);

  // 2. Unmapped items trigger exactly ONE batched light Claude call
  let batchCalls = 0;
  const batchClaude = async (prompt) => {
    batchCalls++;
    return { text: '<tags>["circular", "domain_condition"]</tags>' };
  };
  const unmappedRes = await Mistakes.classifyBatch([
    { text: "Something totally vague about the logic flow in line 4." },
    { text: "Forgot to mention why the square root is valid." }
  ], "English", batchClaude);
  ok("unmapped items use exactly 1 batched Claude call", batchCalls === 1, `calls=${batchCalls}`);
  ok("batched Claude tags applied accurately", unmappedRes[0].tag === "circular" && unmappedRes[1].tag === "domain_condition");

  // 3. Per-student log & repeating threshold (>= 2 times in 14 days)
  const now = Date.now();
  const DAY = 86400000;
  await Mistakes.ingest([{ text: "Quên xét delta >= 0 trước khi dùng Vi-ét." }], "grade_work", "Vietnamese", mockClaude);
  ok("1 occurrence does NOT trigger repeating drill yet", Mistakes.repeatingTags(14, 2).length === 0);

  await Mistakes.ingest([{ text: "Used Vieta without checking discriminant >= 0." }], "practice", "English", mockClaude);
  const rep = Mistakes.repeatingTags(14, 2);
  ok("2 occurrences in 14 days triggers repeating drill for delta_before_vieta", rep.length === 1 && rep[0].tag === "delta_before_vieta");

  // Old mistake (20 days ago) + 1 recent -> NOT repeating in 14-day window
  Learner.recordMistake("equality_case", "old equality miss", "grade_work", now - 20 * DAY);
  Learner.recordMistake("equality_case", "today equality miss", "practice", now);
  ok("1 old (20d) + 1 recent mistake does NOT trigger 14-day repeating drill", !Mistakes.repeatingTags(14, 2).some((x) => x.tag === "equality_case"));

  // 4. Build drills for all 10 tags (0 Claude calls, 1-line rule card + 3 trap items)
  let allDrillsOk = true;
  for (const t of Mistakes.TAXONOMY) {
    const drVi = await Mistakes.buildDrill(t.id, { vi: true });
    const drEn = await Mistakes.buildDrill(t.id, { vi: false });
    if (!drVi || !drVi.rule || drVi.items.length !== 3 || !drEn || !drEn.rule || drEn.items.length !== 3) {
      allDrillsOk = false;
    }
  }
  ok("all 10 taxonomy tags build valid VI & EN drills (rule card + 3 trap items, 0 calls)", allDrillsOk && claudeCalls === 0);

  // 5. Prefers Job 13 Variants when available
  let variantUsed = false;
  const envV = makeEnv({
    Variants: {
      // the real API (11b-variants.js): fromTemplate(template, count, seed) -> array of engine-verified variants
      async fromTemplate(tpl, count, seed) {
        variantUsed = !!(tpl && tpl.engine) && count === 3;
        return [
          { q: "V1", answer: "1", solution: "S1", engine: tpl.engine, answer_only: false },
          { q: "V2", answer: "2", solution: "S2", engine: tpl.engine, answer_only: false },
          { q: "V3", answer: "3", solution: "S3", engine: tpl.engine, answer_only: false }
        ];
      }
    },
    ALG: { state: "ready" }
  });
  const drV = await envV.Mistakes.buildDrill("delta_before_vieta", { vi: false });
  ok("buildDrill prefers Job 13 Variants when available", variantUsed && drV.source === "variants" && drV.items.length === 3);

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
