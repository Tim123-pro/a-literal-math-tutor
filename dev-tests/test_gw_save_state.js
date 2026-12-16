// Save lifecycle: debounce, blur flush, serialized writes, retry and beforeunload protection.
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("src/js/10-grading-works.js", "utf8");
const start = source.indexOf("  function gwSaveStatusText(");
const end = source.indexOf("  async function gwDeleteTest(", start);
if (start < 0 || end < 0) throw new Error("grading save helpers not found");
const helpers = source.slice(start, end);

let nextTimer = 0;
const timers = new Map();
const listeners = {};
const statusEl = {
  textContent: "",
  className: "",
  children: [],
  appendChild(node) { this.children.push(node); }
};
let failNext = false;
let delayNext = null;
const writes = [];
const context = {
  GW: {
    ws: { tests: [] }, test: null, loaded: true,
    saveStatus: "saved", saveError: "", savePromise: Promise.resolve(),
    saveTimer: null, blurSaveBound: false
  },
  Store: {
    setKV: async (key, value) => {
      const snapshot = JSON.parse(JSON.stringify(value));
      if (delayNext && key === delayNext.key) {
        const d = delayNext; delayNext = null;
        await d.promise;
      }
      if (failNext) { failNext = false; return false; }
      writes.push([key, snapshot]);
      return true;
    },
    delKV: async () => true,
    getKV: async () => null
  },
  q: (selector) => selector === "#gwSaveStatus" ? statusEl : null,
  gwL: (_vi, en) => en,
  gwBtn: (label, _cls, onClick) => ({ label, onClick }),
  gwPending: new Map(),
  gwDirtyVersion: new Map(),
  gwInFlight: new Map(),
  gwWritten: new Map(),
  gwStKey: (tid, sid) => "gw-st-" + tid + "-" + sid,
  gwDropPages: () => {},
  byteSize: (value) => JSON.stringify(value).length,
  setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
  clearTimeout: (id) => timers.delete(id),
  window: { addEventListener: (name, fn) => { listeners["window:" + name] = fn; } },
  document: {
    addEventListener: (name, fn) => { listeners["document:" + name] = fn; },
    createTextNode: (text) => ({ text })
  },
  globalThis: null
};
context.globalThis = context;
vm.runInNewContext(helpers + "\nglobalThis.saveTest = gwSaveTest; globalThis.flush = gwFlush; globalThis.hasUnsaved = gwHasUnsavedChanges; globalThis.pending = gwPending;", context);

async function testDebouncedSaveAndBlurCanFlushImmediately() {
  const test = { id: "t1", title: "First", students: [{ id: "s1", name: "A", transcript: "x=1" }] };
  context.GW.test = test;
  context.saveTest(test);
  if (context.GW.saveStatus !== "pending" || !context.hasUnsaved()) throw new Error("edit did not enter pending state");
  await context.flush();
  if (context.GW.saveStatus !== "saved" || context.hasUnsaved()) throw new Error("successful flush did not reach saved state");
  if (!writes.some(([key]) => key === "gw-test-t1") || !writes.some(([key]) => key === "gw-st-t1-s1")) {
    throw new Error("test and student records were not written");
  }
}

async function testFailedSaveIsVisibleAndRetryable() {
  const test = { id: "t2", title: "Second", students: [] };
  failNext = true;
  context.saveTest(test);
  const ok = await context.flush();
  if (ok !== false || context.GW.saveStatus !== "error" || !context.hasUnsaved()) {
    throw new Error("failed save was not retained as unsaved");
  }
  if (!statusEl.textContent.includes("Couldn't save")) throw new Error("save failure was not shown to the teacher");
  await context.flush();
  if (context.GW.saveStatus !== "saved" || context.hasUnsaved()) throw new Error("retry did not clear the save error");
}

async function testNewerEditCannotBeOverwrittenByOlderInFlightSave() {
  const test = { id: "t3", title: "Before", students: [] };
  let release;
  delayNext = { key: "gw-test-t3", promise: new Promise((resolve) => { release = resolve; }) };
  context.saveTest(test);
  const first = context.flush();
  await Promise.resolve();
  test.title = "After";
  context.saveTest(test);
  release();
  await first;
  if (!context.pending.has("t3")) throw new Error("newer edit was incorrectly cleared by the older save");
  await context.flush();
  const saved = writes.filter(([key]) => key === "gw-test-t3").slice(-1)[0];
  if (!saved || saved[1].title !== "After") throw new Error("newer edit was overwritten by an older save");
  if (context.GW.saveStatus !== "saved") throw new Error("latest save did not finish cleanly");
}

if (!source.includes('root.addEventListener("focusout"')) throw new Error("grading fields do not flush when they lose focus");
if (!source.includes('saveStatus.id = "gwSaveStatus"')) throw new Error("save status is not rendered on the grading page");

async function testBeforeUnloadWarnsWhileChangesAreUnsaved() {
  const test = { id: "t4", title: "Unsaved", students: [] };
  context.saveTest(test);
  let prevented = false;
  const event = { preventDefault() { prevented = true; }, returnValue: undefined };
  listeners["window:beforeunload"](event);
  if (!prevented || event.returnValue !== "") throw new Error("beforeunload did not warn about pending changes");
  await context.flush();
}

(async () => {
  await testDebouncedSaveAndBlurCanFlushImmediately();
  await testFailedSaveIsVisibleAndRetryable();
  await testNewerEditCannotBeOverwrittenByOlderInFlightSave();
  await testBeforeUnloadWarnsWhileChangesAreUnsaved();
  process.stdout.write("grading save lifecycle tests passed\\n");
})().catch((error) => { process.stderr.write(String(error.stack || error) + "\\n"); process.exit(1); });
