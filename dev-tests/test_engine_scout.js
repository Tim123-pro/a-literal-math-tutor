// The engine scout (03b): which problems it takes, and the SymPy it writes. Run from the repo root: node dev-tests/test_engine_scout.js
const fs = require("node:fs");
const vm = require("node:vm");
const src = fs.readFileSync("src/js/03b-engine-scout.js", "utf8");
const ctx = { window: {}, console };
vm.runInNewContext(src + "\nthis.engineScout = engineScout; this.scoutTex = scoutTex;", ctx);
let bad = 0;
const eq = (label, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + label + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); };
const goal = (t) => { const r = ctx.engineScout(t); return r && (r.task.goal || r.task.equations); };
const kind = (t) => { const r = ctx.engineScout(t); return r && r.kind; };
// taken
eq("sqrt equation", goal("Giải phương trình $\\sqrt{x+3}=x-3$."), "sqrt(x+3) = x-3");
eq("frac and implicit products", goal("Solve $\\frac{2x-1}{x+2} = 3x$"), "((2*x-1)/(x+2)) = 3*x");
eq("powers and cdot", goal("Giải phương trình: $x^2 - 5x + 6 = 0$"), "x**2-5*x+6 = 0");
eq("power group, cube root", goal("Giải phương trình $\\sqrt[3]{x^{3}+7} = x + 1$"), "root(x**(3)+7, 3) = x+1");
eq("absolute value", goal("Giải phương trình $|2x - 1| = 3$"), "Abs(2*x-1) = 3");
eq("parentheses product", goal("Giải phương trình $(x-1)(x+2) = 2x(x-3)$"), "(x-1)*(x+2) = 2*x*(x-3)");
eq("decimal comma, unicode minus", goal("Giải phương trình $0,5x − 1 = 2$"), "(5/10)*x-1 = 2");
eq("inequality", [kind("Giải bất phương trình $\\frac{x-1}{x+2} \\ge 0$"), goal("Giải bất phương trình $\\frac{x-1}{x+2} \\ge 0$")], ["inequality_solve", "((x-1)/(x+2)) >= 0"]);
eq("inequality \\leq, display math", goal("Solve the inequality $$x^2 - 4 \\leq 0$$"), "x**2-4 <= 0");
eq("system", goal("Giải hệ phương trình $\\begin{cases} x + y = 5 \\\\ xy = 6 \\end{cases}$"), ["x+y = 5", "x*y = 6"]);
eq("dfrac, left/right", goal("Giải phương trình $\\left(\\dfrac{1}{x}\\right) + x = 2$"), "(((1)/(x)))+x = 2");
// not taken
eq("parts", kind("Giải phương trình $x^2=4$. b) $x^3=8$"), null);
eq("parameter", kind("Giải phương trình $x^2 - 2mx + 1 = 0$ với $m = 1$"), null);
eq("integer solutions", kind("Tìm nghiệm nguyên của phương trình $x^2 = y^2 + 1$"), null);
eq("two unknowns in one equation", kind("Giải phương trình $x^2 + y^2 = 0$"), null);
eq("a condition in words", kind("Giải phương trình $x^2 = 4$ trên đoạn [0; 3]"), null);
eq("unknown LaTeX", kind("Giải phương trình $\\log_{2} x = 3$"), null);
eq("e as the unknown", kind("Solve $e^2 = 4$"), null);
eq("prove", kind("Chứng minh $a^2 + b^2 \\ge 2ab$"), null);
eq("inequality called an equation", kind("Giải phương trình $x > 2$"), null);
eq("words around", kind("Giải phương trình sau và biện luận $x^2 = 4$"), null);
eq("nested bars", kind("Giải phương trình $||x|-1| = 2$"), null);
eq("system with too few equations", kind("Giải hệ phương trình $\\begin{cases} x + y + z = 5 \\\\ xy = 6 \\end{cases}$"), null);
console.log(bad ? bad + " FAILED" : "ALL PASS");
process.exit(bad ? 1 : 0);
