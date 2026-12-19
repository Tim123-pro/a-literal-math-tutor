// Answer-key presentation (2.13.1, radical-inequality brief fix 4): stripProcessNotes keeps the finished mathematics,
// drops process notes, and turns an "unsolved" remark into ONE short separate note.
// Run from the repo root: node dev-tests/test_process_notes.js
const fs = require("fs");
const src = fs.readFileSync("src/js/05-prompts.js", "utf8");
const a = src.indexOf("  const NO_PROCESS ="), b = src.indexOf("\n  }\n", src.indexOf("function stripProcessNotes")) + 4;
const { stripProcessNotes, NO_PROCESS } = new Function(src.slice(a, b) + "\nreturn { stripProcessNotes, NO_PROCESS };")();
let fails = 0;
const check = (name, cond, info) => { console.log((cond ? "PASS " : "FAIL ") + name + (!cond && info ? "\n" + info : "")); if (!cond) fails++; };

const PR15_LIKE = [
  "## Problem", "Chứng minh bất đẳng thức.", "", "## Answer", "Chưa chứng minh trọn vẹn.", "",
  "## Solution",
  "> **Hướng suy nghĩ:** nhân hai vế với $\\sqrt{2P}$ rồi dùng AM-GM cho căn bậc ba.",
  "> Ban đầu ta thử dùng Hölder nhưng cách này không được vì mất dấu bằng.",
  "",
  "Nhân hai vế với $\\sqrt{2P} > 0$, bất đẳng thức tương đương với",
  "$$\\sum \\sqrt{(a^2+b^2)(a+b)} \\ge \\sqrt{6S}\\,\\sqrt[6]{P} \\tag{1}$$",
  "Ta có $\\sqrt[3]{P} \\le \\dfrac{\\sum\\sqrt{xy}}{3}$ (bất đẳng thức Cô-si)",
  "",
  "#### Hướng suy nghĩ khác",
  "Ta thử dùng Cauchy-Schwarz trực tiếp cho tổng nhưng thất bại.",
  "Ta cũng thử SOS nhưng các hệ số quá phức tạp.",
  "",
  "**Nhận xét:**",
  "Cách tiếp cận bằng tiếp tuyến cũng không thành công.",
  "",
  "Thử lại: với $a = b = c$ hai vế bằng nhau.",
  "Suy ra chỉ cần chứng minh (2).",
  "Hiện chưa có lời giải hoàn chỉnh cho bất đẳng thức (2). Các cách thử ở trên đều không đi tới kết quả.",
  "",
  "## Key ideas used", "- AM-GM"
].join("\n");

const vi = stripProcessNotes(PR15_LIKE, true);
check("keeps the one key-idea line", vi.includes("> **Hướng suy nghĩ:** nhân hai vế"));
check("drops the blockquote line that narrates an attempt", !vi.includes("thử dùng Hölder"), vi);
check("drops the '#### Hướng suy nghĩ khác' block", !vi.includes("Hướng suy nghĩ khác") && !vi.includes("Cauchy-Schwarz trực tiếp") && !vi.includes("các hệ số quá phức tạp"), vi);
check("drops the '**Nhận xét:**' paragraph", !vi.includes("Nhận xét") && !vi.includes("tiếp tuyến"), vi);
check("keeps the mathematics, the tag and 'Thử lại'", vi.includes("\\tag{1}") && vi.includes("(bất đẳng thức Cô-si)") && vi.includes("Thử lại: với $a = b = c$") && vi.includes("Suy ra chỉ cần chứng minh (2)."), vi);
check("the unsolved remark leaves the solution", !/## Solution[\s\S]*chưa có lời giải hoàn chỉnh[\s\S]*## Phần chưa giải được/.test(vi), vi);
const note = (vi.match(/## Phần chưa giải được\n([^\n]*)/) || [])[1] || "";
check("ONE short note '## Phần chưa giải được' before Key ideas: " + JSON.stringify(note), (vi.match(/## Phần chưa giải được/g) || []).length === 1 && /chưa có lời giải hoàn chỉnh cho bất đẳng thức \(2\)/.test(note) && vi.indexOf("## Phần chưa giải được") < vi.indexOf("## Key ideas used"));
check("the note has no process (the failed-attempt sentence is not copied)", !/cách thử/.test(note));
check("idempotent (applied twice, same text)", stripProcessNotes(vi, true) === vi, stripProcessNotes(vi, true));

const clean = ["## Problem", "Giải phương trình.", "", "## Answer", "$x = 2$", "", "## Solution", "> **Hướng suy nghĩ:** đưa về phương trình bậc hai.", "", "Điều kiện xác định: $x \\ge 0$.",
  "Phương trình đã cho tương đương với: $x^2 - 4 = 0$", "Thử lại: $x = 2$ thỏa mãn.", "Vậy tập nghiệm của phương trình là $S = \\{2\\}$.", "", "## Key ideas used", "- Ý tưởng: bình phương hai vế"].join("\n");
check("a finished answer key is unchanged", stripProcessNotes(clean, true) === clean, stripProcessNotes(clean, true));
const twoParts = ["## Solution", "### a) Tính A (1,0 điểm)", "> **Hướng suy nghĩ:** rút gọn.", "Ta có $A = 1$.", "Vậy $A = 1$.", "### b) Chứng minh (1,0 điểm)", "> **Hướng suy nghĩ:** dùng câu a).", "Theo câu a) suy ra đpcm."].join("\n");
check("one key-idea line per part is kept", stripProcessNotes(twoParts, true) === twoParts, stripProcessNotes(twoParts, true));
const en = stripProcessNotes(["## Solution", "> **Idea:** AM-GM.", "We tried Jensen first, but it did not work.", "We have $a + b \\ge 2\\sqrt{ab}$ (AM-GM).", "The second inequality could not be proved here.", "", "## Key ideas used", "- AM-GM"].join("\n"), false);
check("English: attempt dropped, one '## Not yet solved' note", !en.includes("Jensen") && /## Not yet solved\nThe second inequality could not be proved here\./.test(en) && en.includes("2\\sqrt{ab}"), en);
const fenced = ["## Solution", "```figure", "A = P(0, 0)", "---", "seg A B", "```", "Ta có $AB = 2$."].join("\n");
check("figure blocks untouched", stripProcessNotes(fenced, true) === fenced);
const topLevel = ["## Problem", "x", "## Hướng suy nghĩ", "Ta thử nhiều cách.", "Thử cách 2.", "## Solution", "Ta có $x = 1$."].join("\n");
check("a whole '## Hướng suy nghĩ' section goes", !stripProcessNotes(topLevel, true).includes("nhiều cách") && stripProcessNotes(topLevel, true).includes("Ta có $x = 1$."));
check("the prompt rule names the separate note", /## Phần chưa giải được/.test(NO_PROCESS) && /failed attempts/.test(NO_PROCESS));
console.log("FAILURES: " + fails);
process.exit(fails ? 1 : 0);
