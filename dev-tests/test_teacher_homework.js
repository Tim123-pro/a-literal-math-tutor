#!/usr/bin/env node
// Tests for Job 17: Homework set -> Grading Works test -> 3 graded students -> class report -> next class set + individual extras.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const mistakesSrc = fs.readFileSync(path.join(ROOT, "src/js/24-mistakes.js"), "utf8");
const teacherSrc = fs.readFileSync(path.join(ROOT, "src/js/27-teacher-homework.js"), "utf8");

function makeEnv(vi = true) {
  const GW = { test: null, ws: { profileId: "p0", tests: [] } };
  const gwOpenTests = new Map();
  let saved = 0;
  const gwSaveTest = () => { saved++; };
  const gwRender = () => {};
  const showPage = () => {};
  const gwVi = () => vi;
  const uiVi = () => vi;
  const Hub = {
    mechs: new Map([
      ["m-vieta", { id: "m-vieta", name: "Vieta", extra: [{ q: "Find $m$ for $x^2 - 4x + m = 0$ with $x_1^2 + x_2^2 = 10$.", answer: "3", sol: "Check $\\Delta' \\ge 0$ and $16 - 2m = 10 \\Rightarrow m = 3$." }] }]
    ]),
    norm: (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    findByName: (n) => { for (const m of Hub.mechs.values()) if (m.name.toLowerCase() === String(n || "").toLowerCase()) return m; return null; }
  };
  const fn = new Function("GW", "gwOpenTests", "gwSaveTest", "gwRender", "showPage", "gwVi", "uiVi", "Hub",
    mistakesSrc + "\n" + teacherSrc + "\nreturn { Mistakes, gwAssignHomework, TeacherClass, GW, getSaved: () => saved };");
  return fn(GW, gwOpenTests, gwSaveTest, gwRender, showPage, gwVi, uiVi, Hub);
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

const env = makeEnv(true);

// 1. Turn a Job 15 homework set into a Grading Works test
const hwSet = {
  id: "hw-101",
  title: "Bài tập tuần 12",
  minutes: 20,
  lang: "Vietnamese",
  items: [
    { topic: "Vieta", mechId: "m-vieta", tag: "delta_before_vieta", level: "apply", marks: 2, q: "Tìm $m$ để $x^2 - 2x + m = 0$ có 2 nghiệm thực thỏa $x_1^2 + x_2^2 = 10$.", answer: "-3", solution: "Δ' = 1-m >= 0 và 4-2m = 10 => m = -3.", keyCheck: "checked" },
    { topic: "AM-GM", mechId: "m-amgm", tag: "equality_case", level: "understand", marks: 2, q: "Tìm GTNN của $x + 9/x$ với $x > 0$.", answer: "6", solution: "AM-GM cho $x + 9/x \\ge 6$, dấu bằng tại $x = 3$.", keyCheck: "checked" },
    { topic: "Domain", mechId: "m-dom", tag: "domain_condition", level: "understand", marks: 1, q: "Giải $\\sqrt{x+2} = x$.", answer: "2", solution: "ĐK $x \\ge 0$, bình phương ra $x = 2$.", keyCheck: "checked" }
  ]
};

const test = env.gwAssignHomework(hwSet);
ok("gwAssignHomework converts homework set into Grading Works test with matching questions & key",
  test && test.questions.length === 3 && test.key.length === 3 && test.solutions.length === 3 && test.keySource === "homework");
ok("total marks preserved (2 + 2 + 1 = 5)", test.questions.reduce((s, q) => s + q.parts[0].marks, 0) === 5);

// 2. Seed 3 graded students (1 strong, 2 weak on Vieta + Domain mistakes)
test.students = [
  {
    id: "st1", name: "An",
    result: {
      total: 4.5, max: 5,
      questions: [
        { q: "1", score: 1.5, max: 2, mistakes: [{ kind: "logic", what: "Quên xét delta >= 0 trước khi dùng Vi-ét" }] },
        { q: "2", score: 2, max: 2, mistakes: [] },
        { q: "3", score: 1, max: 1, mistakes: [] }
      ]
    }
  },
  {
    id: "st2", name: "Bình",
    result: {
      total: 2, max: 5,
      questions: [
        { q: "1", score: 0, max: 2, mistakes: [{ kind: "logic", what: "Chưa xét biệt thức delta >= 0 khi áp dụng Vi-ét" }] },
        { q: "2", score: 2, max: 2, mistakes: [] },
        { q: "3", score: 0, max: 1, mistakes: [{ kind: "logic", what: "Không đặt ĐKXĐ x >= 0 nên giữ nghiệm ngoại lai x = -1" }] }
      ]
    }
  },
  {
    id: "st3", name: "Chi",
    result: {
      total: 2.5, max: 5,
      questions: [
        { q: "1", score: 0.5, max: 2, mistakes: [{ kind: "logic", what: "Áp dụng hệ thức Vi-ét mà chưa xét điều kiện Δ >= 0" }] },
        { q: "2", score: 1.5, max: 2, mistakes: [{ kind: "logic", what: "Thiếu dấu bằng xảy ra tại x = 3" }] },
        { q: "3", score: 0.5, max: 1, mistakes: [{ kind: "logic", what: "Quên đối chiếu điều kiện xác định" }] }
      ]
    }
  }
];

// 3. Class report per mechanic & mistake tag (0 Claude calls)
const rep = env.TeacherClass.classReport(test);
ok("classReport counts all 3 graded students and computes average 60%", rep.gradedCount === 3 && rep.classAvgPct === 60, `avg=${rep.classAvgPct}%`);
ok("classReport ranks Vieta as weakest mechanic (avg 33.3%)", rep.mechanics[0].topic === "Vieta" && Math.abs(rep.mechanics[0].avgPct - 33.3) < 0.5, JSON.stringify(rep.mechanics[0]));
ok("classReport identifies delta_before_vieta as top class mistake (3/3 students)",
  rep.mistakes[0].tag === "delta_before_vieta" && rep.mistakes[0].count === 3 && rep.mistakes[0].studentCount === 3,
  JSON.stringify(rep.mistakes[0]));
ok("classReport identifies domain_condition as second class mistake (2 students)",
  rep.mistakes.some((m) => m.tag === "domain_condition" && m.studentCount === 2));
ok("classReport flags weak students Bình (40%) and Chi (50%)",
  rep.weakStudents.length === 2 && rep.weakStudents[0].name === "Bình" && rep.weakStudents[1].name === "Chi");

// 4. Propose next homework for the class + individual extra items for weak students (0 Claude calls!)
const prop = env.TeacherClass.proposeNextClassHomework(test, { vi: true });
ok("proposeNextClassHomework creates a non-empty class set targeting weak mechanics & mistakes",
  prop.nextSet && prop.nextSet.items.length >= 2 && prop.nextSet.items.some((x) => x.tag === "delta_before_vieta"));
ok("proposeNextClassHomework creates individual extra items for both weak students (Bình & Chi)",
  prop.individualExtras.length === 2 && prop.individualExtras.every((e) => e.items.length >= 1));
ok("next class set can be assigned right back into Grading Works cleanly",
  Boolean(env.gwAssignHomework(prop.nextSet)));

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
