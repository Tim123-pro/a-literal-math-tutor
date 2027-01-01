// The text the prompts get for the proofs of eval_app.mjs: node show.mjs OUT.json [vi|en] [ids]
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { porismText, porismPrompt } = new Function(fs.readFileSync(path.join(root, "src/js/07b-porism.js"), "utf8") + "\nreturn { porismText, porismPrompt };")();
const [, , inp, lang = "vi", ids = ""] = process.argv, sizes = [];
for (const r of JSON.parse(fs.readFileSync(inp))) {
  if (r.status !== "proved") continue;
  const t = porismPrompt({ porism: { parts: r.parts.map((p) => porismText(p, lang === "vi")) } }).join("\n");
  sizes.push(t.length);
  if (ids === "all" || ids.split(",").includes(r.id)) console.log("== " + r.id + "  " + r.goal + "  (" + t.length + " characters)\n" + t);
}
sizes.sort((a, b) => a - b);
console.log("proofs " + sizes.length + ", characters: median " + sizes[sizes.length >> 1] + ", p90 " + sizes[Math.floor(sizes.length * 0.9)] + ", max " + sizes.at(-1));
