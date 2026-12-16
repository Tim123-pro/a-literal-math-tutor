// Focused tests for verification and one-shot repair of generated grading corrections.
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const start = source.indexOf("  function gwCorrectionCheckSummary(");
const end = source.indexOf("  async function gwGradeStudent(", start);
if (start < 0 || end < 0) throw new Error("correction verification helpers not found");
const helpers = source.slice(start, end);

function contextFor(stepResults) {
  let stepCalls = 0, repairCalls = 0, repairPrompt = "";
  const context = {
    stepCheckCore: async () => stepResults[Math.min(stepCalls++, stepResults.length - 1)],
    sample: async (prompt) => {
      repairCalls++;
      repairPrompt = prompt;
      return { text: '<correction>{"corrected":"repaired proof"}</correction>' };
    },
    parseJsonTag: (text, name) => {
      const match = text.match(new RegExp("<" + name + ">([\\s\\S]*?)</" + name + ">"));
      return match ? JSON.parse(match[1]) : null;
    },
    modelOptsFor: () => ({}),
    gwSolutionsText: () => "reference proof",
    gwKeyText: () => "marking key",
    gwNumber: (x) => x,
    asData: (_name, value) => String(value),
    isPermanent: () => false,
    gwL: (_vi, en) => en,
    AbortController,
    globalThis: null
  };
  context.globalThis = context;
  vm.runInNewContext(helpers + "\nglobalThis.verify = gwVerifyCorrections;", context);
  return {
    context,
    counts: () => ({ stepCalls, repairCalls }),
    prompt: () => repairPrompt
  };
}

async function testFalseStepTriggersExactlyOneRepairAndRecheck() {
  const bad = [{ say: "1 = 2", pred: "1=2", status: "false", note: "counterexample found" }];
  const good = [{ say: "1 = 1", pred: "1=1", status: "proven", note: "checked exactly" }];
  const h = contextFor([bad, good]);
  const st = { transcript: "student work", result: { questions: [{ q: "1", parts: [{
    part: "a", corrected: "incorrect proof", route: "student route", mistakes: []
  }] }] } };
  await h.context.verify({ text: "problem" }, st, {});
  const part = st.result.questions[0].parts[0];
  if (part.corrected !== "repaired proof") throw new Error("repaired correction was not stored");
  if (part.correctedCheck.status !== "engine_checked" || !part.correctedCheck.retried || !part.correctedCheck.replaced) {
    throw new Error("successful retry did not receive engine_checked status");
  }
  const counts = h.counts();
  if (counts.stepCalls !== 2 || counts.repairCalls !== 1) throw new Error("expected exactly two checks and one repair: " + JSON.stringify(counts));
  if (!h.prompt().includes("counterexample found")) throw new Error("repair prompt omitted the engine's failure note");
}

async function testUnsettledStepsAreNotLabelledVerified() {
  const unchecked = [{ say: "claim", status: "unchecked", note: "solver could not settle it" }];
  const h = contextFor([unchecked]);
  const st = { transcript: "student work", result: { questions: [{ q: "1", parts: [{
    part: "a", corrected: "uncertain proof"
  }] }] } };
  await h.context.verify({ text: "problem" }, st, {});
  const part = st.result.questions[0].parts[0];
  if (part.correctedCheck.status !== "not_checked") throw new Error("unsettled correction was marked verified");
  if (h.counts().stepCalls !== 1 || h.counts().repairCalls !== 0) throw new Error("unexpected retry for a non-false result");
}

async function testFalseStepRemainingAfterRetryStaysUnverified() {
  const bad = [{ say: "1 = 2", status: "false", note: "counterexample found" }];
  const h = contextFor([bad, bad]);
  const st = { transcript: "student work", result: { questions: [{ q: "1", parts: [{
    part: "a", corrected: "incorrect proof"
  }] }] } };
  await h.context.verify({ text: "problem" }, st, {});
  const part = st.result.questions[0].parts[0];
  if (part.correctedCheck.status !== "not_checked" || !part.correctedCheck.retried) {
    throw new Error("remaining false claim was not left unverified");
  }
  const counts = h.counts();
  if (counts.stepCalls !== 2 || counts.repairCalls !== 1) throw new Error("repair loop exceeded its one-retry limit");
}

(async () => {
  await testFalseStepTriggersExactlyOneRepairAndRecheck();
  await testUnsettledStepsAreNotLabelledVerified();
  await testFalseStepRemainingAfterRetryStaysUnverified();
  process.stdout.write("grader correction verification tests passed\\n");
})().catch((error) => { process.stderr.write(String(error.stack || error) + "\\n"); process.exit(1); });
