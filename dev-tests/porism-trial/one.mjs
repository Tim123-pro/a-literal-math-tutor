// One job for the app's porism worker code, from stdin (used by geometry-eval/run_native.py).
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const Porism = new Function(fs.readFileSync(path.join(root, "src/worker/porism-worker.js"), "utf8") + "\nreturn Porism;")();
await Porism.load(fs.readFileSync(path.join(root, "porism/porism.wasm")));
console.log(JSON.stringify(Porism.run(JSON.parse(fs.readFileSync(0, "utf8")))));
