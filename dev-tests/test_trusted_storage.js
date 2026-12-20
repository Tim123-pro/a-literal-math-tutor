#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

function loadGeminiApiFactory() {
  const src = fs.readFileSync(path.join(ROOT, "src", "platform", "gemini-api.js"), "utf8");
  const modelsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "gemini", "models.json"), "utf8"));
  return (extraCfg) => new Function("cfg", src + "\nreturn createPlatform(cfg);")(
    Object.assign({ apiBase: "", modelsConfig: modelsCfg }, extraCfg || {})
  );
}

function makeFakeIdb(initial = {}) {
  const map = new Map(Object.entries(initial));
  let failNextPutWith = null;
  let failViaAbort = false;

  const idb = {
    _map: map,
    setNextPutError(err, viaAbort = false) {
      failNextPutWith = err;
      failViaAbort = viaAbort;
    },
    transaction(_storeName, _mode) {
      const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
      const st = {
        get(k) {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            req.result = map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : undefined;
            if (req.onsuccess) req.onsuccess();
          });
          return req;
        },
        getAllKeys() {
          const req = { result: null, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            req.result = Array.from(map.keys());
            if (req.onsuccess) req.onsuccess();
          });
          return req;
        },
        put(v, k) {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          const err = failNextPutWith;
          const abortMode = failViaAbort;
          failNextPutWith = null;
          failViaAbort = false;
          queueMicrotask(() => {
            if (err) {
              req.error = err;
              tx.error = err;
              if (abortMode && tx.onabort) { tx.onabort(); return; }
              if (req.onerror) req.onerror();
              else if (tx.onerror) tx.onerror();
              return;
            }
            map.set(k, JSON.parse(JSON.stringify(v)));
            req.result = k;
            if (req.onsuccess) req.onsuccess();
          });
          return req;
        },
        delete(k) {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            map.delete(k);
            if (req.onsuccess) req.onsuccess();
          });
          return req;
        }
      };
      tx.objectStore = () => st;
      return tx;
    }
  };
  return idb;
}

function makeFakeMetaStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("ok  ", name);
  } catch (e) {
    console.error("FAIL", name, "\n   ", e && e.stack ? e.stack : e);
    process.exitCode = 1;
  }
}

(async () => {
  const createGeminiApiPlatform = loadGeminiApiFactory();

  await test("inspectBackup accurately counts overlapping vs new keys and backup date", async () => {
    const idb = makeFakeIdb({
      "data/users/local-device/lib/runs/r1": { id: "r1", title: "Local newer version", updatedAt: 200 },
      "data/users/local-device/lib/mechs/m1": { id: "m1", name: "AM-GM" }
    });
    const plat = createGeminiApiPlatform({ idb, metaStorage: makeFakeMetaStorage() });
    const bundle = {
      kind: "mpt-device-backup",
      version: 1,
      exportedAt: "2026-12-20T08:30:00.000Z",
      entries: {
        "data/users/local-device/lib/runs/r1": { id: "r1", title: "Older backup version", updatedAt: 100 },
        "data/users/local-device/lib/runs/r2": { id: "r2", title: "Brand new problem" },
        "data/users/local-device/lib/mechs/m2": { id: "m2", name: "Cauchy-Schwarz" },
        "bad/key/ignored": { nope: true }
      }
    };
    const info = await plat.inspectBackup(bundle);
    assert.strictEqual(info.valid, true);
    assert.strictEqual(info.exportedAt, "2026-12-20T08:30:00.000Z");
    assert.strictEqual(info.overwriteCount, 1);
    assert.strictEqual(info.newCount, 2);
    assert.strictEqual(info.total, 3);
    assert.strictEqual(info.skippedInvalid, 1);
  });

  await test("importBackup mode='add_only' preserves existing local records and adds only new keys", async () => {
    const idb = makeFakeIdb({
      "data/users/local-device/lib/runs/r1": { id: "r1", title: "Local newer version", updatedAt: 200 }
    });
    const plat = createGeminiApiPlatform({ idb, metaStorage: makeFakeMetaStorage() });
    const bundle = {
      kind: "mpt-device-backup",
      version: 1,
      exportedAt: "2026-12-20T08:30:00.000Z",
      entries: {
        "data/users/local-device/lib/runs/r1": { id: "r1", title: "Older backup version", updatedAt: 100 },
        "data/users/local-device/lib/runs/r2": { id: "r2", title: "Added from backup", updatedAt: 150 }
      }
    };
    const res = await plat.importBackup(bundle, { mode: "add_only" });
    assert.strictEqual(res.added, 1);
    assert.strictEqual(res.overwritten, 0);
    assert.strictEqual(res.skippedExisting, 1);
    assert.strictEqual(idb._map.get("data/users/local-device/lib/runs/r1").title, "Local newer version");
    assert.strictEqual(idb._map.get("data/users/local-device/lib/runs/r2").title, "Added from backup");
  });

  await test("importBackup mode='overwrite' replaces overlapping keys and adds new ones", async () => {
    const idb = makeFakeIdb({
      "data/users/local-device/lib/runs/r1": { id: "r1", title: "Local version" }
    });
    const plat = createGeminiApiPlatform({ idb, metaStorage: makeFakeMetaStorage() });
    const bundle = {
      kind: "mpt-device-backup",
      version: 1,
      exportedAt: "2026-12-20T08:30:00.000Z",
      entries: {
        "data/users/local-device/lib/runs/r1": { id: "r1", title: "Backup version" },
        "data/users/local-device/lib/runs/r2": { id: "r2", title: "New version" }
      }
    };
    const res = await plat.importBackup(bundle, { mode: "overwrite" });
    assert.strictEqual(res.overwritten, 1);
    assert.strictEqual(res.added, 1);
    assert.strictEqual(res.count, 2);
    assert.strictEqual(idb._map.get("data/users/local-device/lib/runs/r1").title, "Backup version");
    assert.strictEqual(idb._map.get("data/users/local-device/lib/runs/r2").title, "New version");
  });

  await test("storageStatus reports usage %, warns above 80%, and requests persistence", async () => {
    let persistCalls = 0;
    const fakeStorage = {
      async estimate() { return { usage: 85 * 1024 * 1024, quota: 100 * 1024 * 1024 }; },
      async persisted() { return false; },
      async persist() { persistCalls++; return true; }
    };
    const plat = createGeminiApiPlatform({ idb: makeFakeIdb(), navigatorStorage: fakeStorage, metaStorage: makeFakeMetaStorage() });
    const st = await plat.storageStatus({ requestPersist: true });
    assert.strictEqual(st.pct, 85);
    assert.strictEqual(st.highUsage, true);
    assert.strictEqual(st.persisted, true);
    assert.strictEqual(persistCalls, 1);

    const lowStorage = {
      async estimate() { return { usage: 10 * 1024 * 1024, quota: 100 * 1024 * 1024 }; },
      async persisted() { return false; },
      async persist() { return false; }
    };
    const plat2 = createGeminiApiPlatform({ idb: makeFakeIdb(), navigatorStorage: lowStorage, metaStorage: makeFakeMetaStorage() });
    const st2 = await plat2.storageStatus({ requestPersist: true });
    assert.strictEqual(st2.pct, 10);
    assert.strictEqual(st2.highUsage, false);
    assert.strictEqual(st2.persisted, false);
  });

  await test("backupReminderStatus triggers at 20 writes and after 14 days, and clears after exportBackup", async () => {
    let fakeNow = Date.parse("2026-12-01T00:00:00.000Z");
    const idb = makeFakeIdb();
    const plat = createGeminiApiPlatform({ idb, metaStorage: makeFakeMetaStorage(), now: () => fakeNow });
    await plat.initStorage();

    for (let i = 1; i <= 19; i++) {
      await plat.db.doc("data/users/local-device/lib/runs/r" + i).set({ id: "r" + i });
    }
    assert.strictEqual(plat.backupReminderStatus().needed, false, "19 writes should not trigger yet");

    await plat.db.doc("data/users/local-device/lib/runs/r20").set({ id: "r20" });
    const st20 = plat.backupReminderStatus();
    assert.strictEqual(st20.needed, true, "20 writes triggers reminder");
    assert.strictEqual(st20.overdueWrites, true);

    await plat.exportBackup();
    const afterBackup = plat.backupReminderStatus();
    assert.strictEqual(afterBackup.needed, false, "exportBackup clears reminder");
    assert.strictEqual(afterBackup.writesSinceBackup, 0);

    fakeNow += 14 * 86400000;
    const after14d = plat.backupReminderStatus();
    assert.strictEqual(after14d.needed, true, "14 days since backup triggers reminder");
    assert.strictEqual(after14d.overdueDays, true);
    assert.strictEqual(after14d.daysSince, 14);
  });

  await test("QuotaExceededError surfaces code='quota_exceeded' on set() and importBackup() with no silent loss", async () => {
    const idb = makeFakeIdb();
    const plat = createGeminiApiPlatform({ idb, metaStorage: makeFakeMetaStorage() });
    await plat.initStorage();

    const qErr = Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError", code: 22 });
    idb.setNextPutError(qErr, false);
    let caught = null;
    try {
      await plat.db.doc("data/users/local-device/lib/runs/r_big").set({ id: "r_big" });
    } catch (e) { caught = e; }
    assert.ok(caught, "set() must reject on QuotaExceededError");
    assert.strictEqual(caught.code, "quota_exceeded");

    // Also test tx.onabort path (browsers commonly abort IndexedDB transactions on quota failure)
    idb.setNextPutError(qErr, true);
    let caughtAbort = null;
    try {
      await plat.importBackup({
        kind: "mpt-device-backup",
        version: 1,
        entries: { "data/users/local-device/lib/runs/r_imp": { id: "r_imp" } }
      }, { mode: "overwrite" });
    } catch (e) { caughtAbort = e; }
    assert.ok(caughtAbort, "importBackup() must reject on tx.onabort QuotaExceededError");
    assert.strictEqual(caughtAbort.code, "quota_exceeded");
  });

  if (!process.exitCode) {
    console.log("ALL PASS (" + passed + "/" + passed + ")");
  }
})();
