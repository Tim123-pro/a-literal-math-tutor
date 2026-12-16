// Report generation must have one page-level owner, not button-local state.
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const start = source.indexOf("  function gwReportStart(");
const end = source.indexOf("  async function gwReportPdf(", start);
if (start < 0 || end < 0) throw new Error("report lifecycle helpers not found");
const helpers = source.slice(start, end);
const nodes = {
  "#gwReportProgress": { textContent: "" },
  "#gwReportAll": { textContent: "All reports (PDF)" },
  "#gwReportStudent-s1": { textContent: "Report (PDF)" }
};
const context = {
  GW: { report: { busy: false, progress: "", kind: "", studentId: null } },
  gwL: (_vi, en) => en,
  q: (selector) => nodes[selector] || null,
  globalThis: null
};
context.globalThis = context;
vm.runInNewContext(helpers + "\nglobalThis.startReport = gwReportStart; globalThis.setReportProgress = gwReportSetProgress; globalThis.finishReport = gwReportFinish;", context);

const classList = [{ id: "s1" }, { id: "s2" }];
if (!context.startReport(classList, "class")) throw new Error("first class report did not start");
if (!context.GW.report.busy || context.GW.report.kind !== "class") throw new Error("class report state was not retained");
if (context.startReport(classList, "class")) throw new Error("a second report was allowed to start concurrently");
context.setReportProgress("Making report 3/25…");
if (context.GW.report.progress !== "Making report 3/25…") throw new Error("progress was not stored in page state");
if (nodes["#gwReportProgress"].textContent !== "Making report 3/25…") throw new Error("class progress indicator was not updated");
if (nodes["#gwReportAll"].textContent !== "Making report 3/25…") throw new Error("active report button was not updated");
context.finishReport();
if (context.GW.report.busy || context.GW.report.progress) throw new Error("report state was not cleared after completion");

if (!context.startReport([{ id: "s1" }], "student")) throw new Error("single-student report did not start after completion");
if (context.GW.report.studentId !== "s1" || context.GW.report.kind !== "student") throw new Error("single-student report owner was not recorded");
context.setReportProgress("Making the PDF…");
if (nodes["#gwReportStudent-s1"].textContent !== "Making the PDF…") throw new Error("single-student button progress was not updated");
context.finishReport();

if (!source.includes("GW.report.busy || (T0.students || []).some((x) => x.busy)")) {
  throw new Error("class report button is not disabled from shared state");
}
if (!source.includes("st.busy || GW.report.busy")) throw new Error("student report button is not disabled from shared state");
if (!source.includes('progress.id = "gwReportProgress"')) throw new Error("class progress status is not recreated from page state");
process.stdout.write("grading report state tests passed\\n");
