// Lessons (23) and the idea cards (13b) without the page (node); answers are read with the placement test's reader (22b).
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const geoWords = read("src/js/14-geometry.js").match(/const GEO_WORDS = .*\n/)[0];
function load(cards) {
  const src = geoWords + ["22b-placement", "13b-ideas", "23-lessons"].map((f) => read("src/js/" + f + ".js")).join("\n");
  const q = (sel) => (sel === "#idea-cards" ? { textContent: cards || read("src/data/idea-cards.json") } : null);
  return vm.runInThisContext("(function (q, uiVi) {" + src + "\nreturn { Lessons, IdeaCards, Placement }; })")(q, () => true);
}
module.exports = { load, ideas: () => load().IdeaCards };
