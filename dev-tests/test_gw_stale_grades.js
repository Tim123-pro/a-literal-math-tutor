// A grade must remain tied to the exact transcript version used to produce it.
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const start = source.indexOf("  function gwGradeTranscriptKey(");
const end = source.indexOf("  function gwRetotal(", start);
if (start < 0 || end < 0) throw new Error("grade version helpers not found");
const helpers = source.slice(start, end);
const nodes = {
  "#gwGradeVersion-s1": { hidden: true, textContent: "", className: "" },
  "#gwClassVersion-s1": { hidden: true, textContent: "", className: "" }
};
let confirmation = "";
const context = {
  gwHash: (text) => "hash:" + String(text),
  gwNumber: (text) => String(text || ""),
  gwL: (_vi, en) => en,
  q: (selector) => nodes[selector] || null,
  confirm: (message) => { confirmation = message; return true; },
  globalThis: null
};
context.globalThis = context;
vm.runInNewContext(helpers + "\nglobalThis.key = gwGradeTranscriptKey; globalThis.stale = gwGradeIsStale; globalThis.unknown = gwGradeVersionUnknown; globalThis.freshness = gwGradeFreshnessText; globalThis.update = gwUpdateGradeFreshness; globalThis.confirmVersions = gwConfirmGradeVersions;", context);

const student = { id: "s1", transcript: "L1: x = 2", result: { total: 1 }, gradedTranscriptKey: "hash:L1: x = 2" };
if (context.stale(student) || context.unknown(student)) throw new Error("matching transcript was incorrectly marked stale");
student.transcript = "L1: x = 3";
if (!context.stale(student)) throw new Error("edited transcript was not marked stale");
if (!context.freshness(student).includes("regrade")) throw new Error("stale grade warning is missing");
context.update(student);
if (nodes["#gwGradeVersion-s1"].hidden || nodes["#gwClassVersion-s1"].hidden) throw new Error("stale badge did not appear on card and class row");
if (nodes["#gwGradeVersion-s1"].className.indexOf("bad") < 0) throw new Error("stale badge is not a warning");

const legacy = { id: "s1", transcript: "old text", result: { total: 1 } };
if (!context.unknown(legacy) || context.stale(legacy)) throw new Error("legacy grade version was misclassified");
if (!context.confirmVersions([student, legacy], "CSV")) throw new Error("stale/legacy export confirmation was not accepted");
if (!confirmation.includes("changed")) throw new Error("export confirmation omitted the stale grade warning");
student.gradedTranscriptKey = context.key(student);
if (context.stale(student)) throw new Error("regraded transcript still appears stale");
if (!source.includes("gwUpdateGradeFreshness(st);")) throw new Error("transcript edits do not refresh stale badges");
if (!source.includes('ta.disabled = !!st.busy || GW.report.busy;')) throw new Error("transcript can change during grading or report generation");
if (!source.includes('if (!gwConfirmGradeVersions(list, "PDF")) return;')) throw new Error("PDF export does not warn about stale grades");
if (!source.includes("if (st.result && !st.gradedTranscriptKey) st.gradedTranscriptKey = gwGradeTranscriptKey(st);")) throw new Error("grades saved before versions were recorded are not adopted on load");
process.stdout.write("stale grading version tests passed\n");
