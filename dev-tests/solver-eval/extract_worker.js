// Write the app's engine worker (ENGINE_WORKER_SRC in src/js/07-engine-loader.js) to a file, so the bench runs
// exactly the app's loading and job handling.  Usage: node extract_worker.js LOADER.js OUT.js
const fs = require("fs");
const [loader, out] = process.argv.slice(2);
const s = fs.readFileSync(loader, "utf8");
const a = s.indexOf("const ENGINE_WORKER_SRC = [");
const b = s.indexOf('].join("\\n");', a);
if (a < 0 || b < 0) throw new Error("ENGINE_WORKER_SRC not found in " + loader);
fs.writeFileSync(out, eval(s.slice(a + "const ENGINE_WORKER_SRC = ".length, b + 1)).join("\n"));
