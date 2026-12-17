// The engine scout (03b): which problems it takes, and the SymPy it writes. Run from the repo root: node dev-tests/test_engine_scout.js
const fs = require("node:fs");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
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

// New accepted forms (Job 1). These are also sent to the real solver below.
const accepted = [
  ["equation on next line", "Giải phương trình sau:\nx^2 - 5x + 6 = 0", "equation"],
  ["equation in display math after command", "Giải phương trình sau: $$x^2 - 9 = 0$$", "equation"],
  ["equation in bracket display math", "Giải phương trình sau:\\[x^2 - 16 = 0\\]", "equation"],
  ["find x with two math spans", "Tìm $x$, biết: $x + 2 = 5$", "equation"],
  ["find x without delimiters", "Tìm x biết x^2 = 4", "equation"],
  ["evaluate numeric fraction and root", "Tính: $\\frac{1}{2}+\\sqrt{9}$", "evaluate"],
  ["evaluate named expression with pi", "Tính giá trị của biểu thức A = $\\pi^2$", "evaluate"],
  ["Evaluate numeric expression", "Evaluate $\\sqrt{16}+\\frac{1}{2}$", "evaluate"],
  ["Compute powers", "Compute $2^5$", "evaluate"],
  ["evaluate plain numeric expression", "Tính: 3^2+4^2", "evaluate"],
  ["matrix system", "Giải hệ phương trình $\\left\\{\\begin{matrix} x+y=5 \\\\ x-y=1 \\end{matrix}\\right.$", "system"],
  ["existing cases format remains accepted", "Giải hệ phương trình $\\begin{cases} x+y=5 \\\\ xy=6 \\end{cases}$", "system"],
  ["inline plain Vietnamese equation", "Giải phương trình: x^2 - 5x + 6 = 0", "equation"],
  ["inline plain English equation", "Solve the equation: x^2 = 9", "equation"],
  ["parenthesised display math", "Giải phương trình sau: \\(x^2 - 25 = 0\\)", "equation"],
  ["Vietnamese evaluation without của", "Tính giá trị biểu thức A = $2^3$", "evaluate"],
  ["cube-root numeric evaluation", "Tính giá trị biểu thức $\\sqrt[3]{8}$", "evaluate"],
  ["pi numeric evaluation", "Compute $\\pi^2$", "evaluate"],
  ["aligned matrix system", "Giải hệ phương trình $\\left\\{\\begin{aligned}x+y=5 \\\\ x-y=1\\end{aligned}\\right.$", "system"],
  // review (Claude): any one-letter unknown, a closing full stop, "biểu thức sau"
  ["find y", "Tìm y biết y+2=5", "equation"],
  ["find t, full stop", "Tìm $t$, biết: $3t = 6$.", "equation"],
  ["evaluation with a full stop", "Tính $2+3$.", "evaluate"],
  ["evaluation of the expression below", "Tính giá trị của biểu thức sau: $\\sqrt{12}-\\sqrt{3}$", "evaluate"]
];
const solverCases = [];
for (const [label, input, want] of accepted) {
  const got = ctx.engineScout(input);
  eq(label, got && got.kind, want);
  if (got) {
    solverCases.push({ label, kind: got.kind, task: got.task });
    eq("task id: " + label, got.task.id, "t1");
    if (got.kind === "evaluate") {
      eq("numeric task has no variables: " + label, got.task.vars, []);
      eq("numeric task has a goal: " + label, typeof got.task.goal, "string");
    } else if (got.kind === "system") {
      eq("system task has equations: " + label, got.task.equations.length, 2);
      eq("system task variable count: " + label, got.task.vars.length, 2);
    } else {
      eq("equation task has one variable: " + label, got.task.vars.length, 1);
      eq("equation task has a relation: " + label, typeof got.task.goal, "string");
    }
  }
}
const refused = [
  ["find x but solve another variable", "Tìm x biết y+2=5"],
  ["find x with inequality", "Tìm x biết x^2 > 4"],
  ["find e (a constant)", "Tìm e biết e = 2"],
  ["find x but the equation is in y", "Tìm x biết y = 2"],
  // review (Claude): an equation number after the formula is a label, not a factor (2x = 4 (2) is not 2x = 8)
  ["equation number in brackets", "Giải phương trình: 2x = 4 (2)"],
  ["equation number after quad", "Giải phương trình $2x = 4 \\quad (2)$"],
  ["equation number with tag", "Giải phương trình $2x = 4 \\tag{1}$"],
  ["evaluation with a number label", "Tính: 2+3 (1)"],
  ["evaluate variable expression", "Tính $x+2$"],
  ["evaluate Euler's number", "Tính $e^2$"],
  ["evaluate unsupported trig", "Evaluate $\\sin(\\pi/2)$"],
  ["evaluation with extra prose", "Tính $2+3$ rồi giải thích"],
  ["evaluation with multiple formulae", "Tính $2+3$ và $4+5$"],
  ["equation with interval condition", "Giải phương trình sau:\nx^2=4 trên đoạn [0;3]"],
  ["equation with extra words", "Giải phương trình sau:\nx^2=4 và nêu điều kiện"],
  ["matrix system with four rows", "Giải hệ phương trình $\\left\\{\\begin{matrix} x=1 \\\\ y=2 \\\\ z=3 \\\\ w=4 \\end{matrix}\\right.$"],
  ["matrix system with one row", "Giải hệ phương trình $\\left\\{\\begin{matrix} x+y=5 \\end{matrix}\\right.$"],
  ["malformed matrix system", "Giải hệ phương trình $\\left\\{\\begin{matrix} x+y=5 \\end{matrix}$"],
  ["nested absolute bars stay refused", "Giải phương trình $||x|-1|=2$"],
  ["multiple parts stay refused", "Giải phương trình sau:\nx^2=4\nb) y^2=9"],
  ["bare equation without command", "x^2 = 4"],
  ["inline equation with extra condition", "Giải phương trình: x^2=4 và x>0"],
  ["Vietnamese evaluation with variable", "Tính giá trị biểu thức $x+2$"],
  ["Vietnamese evaluation with unsupported log", "Tính giá trị biểu thức $\\log(2)$"],
  ["multiple unwrapped evaluation formulae", "Tính giá trị biểu thức $2+3$; $4+5$"]
];
for (const [label, input] of refused) eq(label, ctx.engineScout(input), null);

(async () => {
  let server = null;
  try {
    // Start the native algebra engine from engine-src so its imports resolve exactly as in development.
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    // an engine server that already runs on 8766 (the browser suites start one) is reused, not started twice
    let running = false;
    try { running = (await fetch("http://127.0.0.1:8766/alg", { method: "POST", body: JSON.stringify({ mode: "solve", tasks: [{ kind: "evaluate", vars: [], goal: "1+1" }], seconds: 2 }) })).ok; } catch (_) {}
    if (!running) server = spawn(process.env.PYTHON || "python3", ["../dev-tests/server2.py"], { cwd: "engine-src", stdio: "ignore" });
    let ready = false;
    for (let i = 0; i < 80; i++) {
      if (server && server.exitCode !== null) throw new Error("server2.py exited with code " + server.exitCode);
      try {
        const response = await fetch("http://127.0.0.1:8766/alg", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "solve", tasks: [{ kind: "evaluate", vars: [], goal: "1+1" }], seconds: 2 })
        });
        if (response.ok) {
          const payload = await response.json();
          if (payload?.results?.[0]?.status === "value_exact") { ready = true; break; }
        }
      } catch (_) {}
      await pause(100);
    }
    if (!ready) throw new Error("native algebra server did not become ready on 127.0.0.1:8766");
    for (const item of solverCases) {
      const response = await fetch("http://127.0.0.1:8766/alg", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "solve", tasks: [item.task], seconds: 8 })
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = await response.json();
      const result = payload?.results?.[0];
      const status = result?.status;
      const want = item.kind === "evaluate" ? "value_exact" : "solved_exact";
      eq("solver exact: " + item.label + " (" + status + ")", status, want);
      if (item.kind !== "evaluate" && status === "solved_exact") {
        eq("solver completeness: " + item.label, result.complete, true);
      }
    }
  } catch (e) {
    bad++;
    console.log("FAIL solver integration: " + e.message);
  } finally {
    if (server && server.exitCode === null) server.kill();
  }
  console.log(bad ? bad + " FAILED" : "ALL PASS");
  process.exit(bad ? 1 : 0);
})();
