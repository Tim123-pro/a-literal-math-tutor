#!/usr/bin/env node
"use strict";
/**
 * Record-and-replay upstream proxy for Gemini evals (Job 30).
 *
 * Point Route B's server (`gemini/server/server.js`) at this proxy via GEMINI_BASE_URL:
 *   Record: node proxy.js --mode record --dir ./cassettes --port 8779
 *   Replay: node proxy.js --mode replay --dir ./cassettes --port 8779  (no API key, $0 cost)
 *
 * Security: strips API keys and all auth/cookie headers before saving cassettes.
 */
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");

const DEFAULT_UPSTREAM = "https://generativelanguage.googleapis.com";

function canonicalize(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map(canonicalize);
  const out = {};
  Object.keys(val).sort().forEach((k) => { out[k] = canonicalize(val[k]); });
  return out;
}

function cleanPath(rawUrl) {
  const u = new URL(rawUrl || "/", "http://127.0.0.1");
  u.searchParams.delete("key");
  const qs = u.searchParams.toString();
  return u.pathname + (qs ? "?" + qs : "");
}

function requestHash(method, rawUrl, bodyText) {
  const cp = cleanPath(rawUrl);
  let normBody = String(bodyText || "");
  if (normBody.trim()) {
    try { normBody = JSON.stringify(canonicalize(JSON.parse(normBody))); } catch {}
  }
  return crypto.createHash("sha256").update(method.toUpperCase() + "\n" + cp + "\n" + normBody, "utf8").digest("hex");
}

function scrub(str, secrets) {
  let out = String(str == null ? "" : str);
  for (const s of (secrets || [])) {
    if (s && s.length >= 6) out = out.split(s).join("[REDACTED]");
  }
  return out;
}

function createReplayProxy(opts = {}) {
  const mode = opts.mode || "replay"; // "record" | "replay"
  const dir = path.resolve(opts.dir || path.join(__dirname, "cassettes"));
  const upstreamUrl = (opts.upstreamUrl || DEFAULT_UPSTREAM).replace(/\/+$/, "");
  const fallbackKey = opts.apiKey !== undefined ? opts.apiKey : (process.env.GEMINI_API_KEY || "");
  const stats = { recorded: 0, replayed: 0, misses: [] };

  if (mode === "record") fs.mkdirSync(dir, { recursive: true });

  function cassettePath(hash) {
    return path.join(dir, hash + ".json");
  }

  function writeIndex(entry) {
    const idxPath = path.join(dir, "index.json");
    let idx = {};
    try { if (fs.existsSync(idxPath)) idx = JSON.parse(fs.readFileSync(idxPath, "utf8")); } catch {}
    idx[entry.hash] = { method: entry.method, path: entry.path, status: entry.response.status, recordedAt: entry.recordedAt };
    fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2), "utf8");
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const bodyText = Buffer.concat(chunks).toString("utf8");
      const cp = cleanPath(req.url);
      const hash = requestHash(req.method, req.url, bodyText);
      const cFile = cassettePath(hash);

      if (mode === "replay") {
        if (!fs.existsSync(cFile)) {
          stats.misses.push({ hash, method: req.method, path: cp });
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          return res.end(JSON.stringify({
            code: "needs_fresh_recording",
            message: "needs a fresh recording (no recorded cassette for " + req.method + " " + cp + " hash=" + hash.slice(0, 12) + ")",
            hash,
            method: req.method,
            path: cp
          }));
        }
        const cassette = JSON.parse(fs.readFileSync(cFile, "utf8"));
        stats.replayed++;
        res.writeHead(cassette.response.status || 200, {
          "Content-Type": cassette.response.contentType || "application/json; charset=utf-8",
          "X-Gemini-Replay": "hit",
          "X-Gemini-Replay-Hash": hash
        });
        return res.end(cassette.response.body || "");
      }

      // Record mode: forward upstream, strip all keys/headers, save exact response
      const incomingKey = String(req.headers["x-goog-api-key"] || "");
      const key = incomingKey || fallbackKey;
      const secrets = [incomingKey, fallbackKey].filter(Boolean);
      const headers = {};
      if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];
      if (key) headers["x-goog-api-key"] = key;

      try {
        const up = await fetch(upstreamUrl + cp, {
          method: req.method,
          headers,
          body: (req.method === "GET" || req.method === "HEAD") ? undefined : bodyText
        });
        const respText = scrub(await up.text(), secrets);
        const contentType = up.headers.get("content-type") || "application/json; charset=utf-8";
        let reqObj = null;
        try { reqObj = bodyText ? JSON.parse(scrub(bodyText, secrets)) : null; } catch { reqObj = scrub(bodyText, secrets); }
        const cassette = {
          hash,
          method: req.method,
          path: cp,
          requestBody: reqObj,
          response: { status: up.status, contentType, body: respText },
          recordedAt: new Date().toISOString()
        };
        fs.writeFileSync(cFile, JSON.stringify(cassette, null, 2), "utf8");
        writeIndex(cassette);
        stats.recorded++;
        res.writeHead(up.status, {
          "Content-Type": contentType,
          "X-Gemini-Replay": "recorded",
          "X-Gemini-Replay-Hash": hash
        });
        return res.end(respText);
      } catch (e) {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ code: "record_upstream_error", message: scrub((e && e.message) || String(e), secrets) }));
      }
    });
  });

  server.stats = stats;
  server.requestHash = requestHash;
  return server;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const getArg = (flag, dflt) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
  const mode = getArg("--mode", "replay");
  const dir = getArg("--dir", path.join(__dirname, "cassettes"));
  const port = Number(getArg("--port", 8779));
  const upstreamUrl = getArg("--upstream", DEFAULT_UPSTREAM);
  const srv = createReplayProxy({ mode, dir, upstreamUrl });
  srv.listen(port, "127.0.0.1", () => {
    process.stdout.write(`Gemini replay proxy (${mode}) listening on http://127.0.0.1:${port} (dir=${dir})\n`);
  });
}

module.exports = { createReplayProxy, requestHash, canonicalize, cleanPath };
