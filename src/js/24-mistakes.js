  // ---------- mistake log & targeted drills (Job 14) ----------
  var Mistakes = {
    VERSION: 1,
    MAX_DRILLS: 30,
    MAX_BYTES: 160000,
    drills: {}, // tag -> drill object
    activeTag: null,
    busy: false,
    saveTimer: null,

    // 10-tag error taxonomy (VI + EN) with one-line rule cards and verified seed trap items
    TAXONOMY: [
      {
        id: "delta_before_vieta",
        vi: "Chưa xét Δ ≥ 0 trước khi dùng Vi-ét",
        en: "Δ not checked before Vieta",
        ruleVi: "Luôn xét điều kiện có nghiệm Δ ≥ 0 (hoặc Δ' ≥ 0) trước khi áp dụng hệ thức Vi-ét.",
        ruleEn: "Always verify Δ ≥ 0 (real roots exist) before applying Vieta's formulas.",
        patterns: [
          /\b(delta|discriminant|biet thuc)\b.*\b(vi ?et|vieta|nghiem|root)\b/,
          /\b(vi ?et|vieta)\b.*\b(delta|discriminant|dieu kien co nghiem|real roots|>= ?0|khong xet|chua xet|quen xet|forgot|missing|check)\b/,
          /\b(chua xet|quen xet|khong xet|did not check|forgot to check|without checking)\b.*\b(delta|discriminant|biet thuc)\b/,
          /\bdelta\s*>=\s*0\b/
        ],
        variantTemplate: {
          q: "Find all real values of $m$ such that $x^2 - {2*k}x + m = 0$ has two real roots $x_1, x_2$ satisfying $x_1^2 + x_2^2 = {s}$.",
          params: { k: { type: "int", min: 2, max: 5 }, s: { type: "int", min: 2, max: 30 } },
          constraints: ["s > 0"],
          engine: { kind: "equation", vars: ["m"], goal: "(2*k)**2 - 2*m == s", given: ["(2*k)**2 - 4*m >= 0"] },
          solution: "Condition for real roots: $\\Delta' = {k}^2 - m \\ge 0 \\iff m \\le {k*k}$. By Vieta, $x_1^2 + x_2^2 = (2\\cdot {k})^2 - 2m = {s}$, giving $m = {(4*k*k - s)/2}$ (check $m \\le {k*k}$)."
        },
        drills: [
          {
            qVi: "Tìm $m$ để phương trình $x^2 - 2x + m = 0$ có hai nghiệm thực $x_1, x_2$ thỏa $x_1^2 + x_2^2 = 10$. (Cẩn thận bẫy $\\Delta' \\ge 0$!)",
            qEn: "Find $m$ so that $x^2 - 2x + m = 0$ has two real roots $x_1, x_2$ with $x_1^2 + x_2^2 = 10$. (Watch the $\\Delta' \\ge 0$ trap!)",
            answer: "-3",
            solutionVi: "Điều kiện có nghiệm thực: $\\Delta' = 1 - m \\ge 0 \\iff m \\le 1$. Theo Vi-ét: $x_1^2 + x_2^2 = 4 - 2m = 10 \\iff m = -3$ (thỏa $m \\le 1$).",
            solutionEn: "Real roots require $\\Delta' = 1 - m \\ge 0 \\iff m \\le 1$. By Vieta: $4 - 2m = 10 \\Rightarrow m = -3$ (satisfies $m \\le 1$).",
            engine: { kind: "equation", vars: ["m"], goal: "4 - 2*m == 10", given: ["1 - m >= 0"] }
          },
          {
            qVi: "Có bao nhiêu giá trị thực của $m$ để $x^2 - 4x + m = 0$ có hai nghiệm thực thỏa $x_1^2 + x_2^2 = 6$? (Kiểm tra $\\Delta' \\ge 0$!)",
            qEn: "How many real values of $m$ make $x^2 - 4x + m = 0$ have two real roots with $x_1^2 + x_2^2 = 6$? (Check $\\Delta' \\ge 0$!)",
            answer: "0",
            solutionVi: "Theo Vi-ét: $16 - 2m = 6 \\Rightarrow m = 5$. Nhưng $\\Delta' = 4 - m = -1 < 0$ nên vô nghiệm thực! Vậy có $0$ giá trị $m$.",
            solutionEn: "Vieta gives $16 - 2m = 6 \\Rightarrow m = 5$, but $\\Delta' = 4 - 5 = -1 < 0$, so no real roots exist! Answer: $0$.",
            engine: { kind: "equation", vars: ["m"], goal: "16 - 2*m == 6", given: ["4 - m >= 0"] }
          },
          {
            qVi: "Tìm $m$ để $x^2 - 6x + m = 0$ có hai nghiệm thực dương thỏa $x_1^2 + x_2^2 = 20$.",
            qEn: "Find $m$ so that $x^2 - 6x + m = 0$ has two positive real roots with $x_1^2 + x_2^2 = 20$.",
            answer: "8",
            solutionVi: "Điều kiện: $\\Delta' = 9 - m \\ge 0 \\iff m \\le 9$ và $P = m > 0$. Theo Vi-ét: $36 - 2m = 20 \\iff m = 8$ (thỏa $0 < 8 \\le 9$).",
            solutionEn: "Conditions: $\\Delta' = 9 - m \\ge 0 \\iff m \\le 9$ and $P = m > 0$. Vieta gives $36 - 2m = 20 \\Rightarrow m = 8$ (valid).",
            engine: { kind: "equation", vars: ["m"], goal: "36 - 2*m == 20", given: ["9 - m >= 0", "m > 0"] }
          }
        ]
      },
      {
        id: "ineq_sign_flip",
        vi: "Đổi chiều khi nhân/chia bất đẳng thức",
        en: "Sign when multiplying an inequality",
        ruleVi: "Trước khi nhân/chia hai vế bất đẳng thức cho một biểu thức, luôn kiểm tra dấu của nó (âm thì phải đổi chiều!).",
        ruleEn: "Before multiplying or dividing an inequality by an expression, check its sign (flip the sign if negative!).",
        patterns: [
          /\b(doi chieu|sai chieu|doi dau|flip|reverse|sign flip)\b.*\b(bat dang thuc|inequalit\w*|nhan|chia|am|negative|multiply\w*|divide\w*)\b/,
          /\b(nhan|chia|multiply\w*|divide\w*)\b.*\b(so am|bieu thuc am|am duong|negative|khong xet dau|chua xet dau|without checking sign|doi chieu|sai chieu|flip)\b/,
          /\b(bat dang thuc|inequalit\w*)\b.*\b(chua xet dau|khong doi chieu|sai chieu|forgot to flip|wrong direction|sign when multiplying)\b/
        ],
        drills: [
          {
            qVi: "Giải bất phương trình $-3x + 6 > 0$. Tìm nghiệm $x$ (dạng $x < a$, nhập giá trị $a$).",
            qEn: "Solve $-3x + 6 > 0$. Write the upper bound $a$ in $x < a$.",
            answer: "2",
            solutionVi: "$-3x > -6$. Chia hai vế cho $-3 < 0$ phải đổi chiều: $x < 2$.",
            solutionEn: "$-3x > -6$. Dividing by $-3 < 0$ flips the sign: $x < 2$.",
            engine: { kind: "equation", vars: ["x"], goal: "-3*x + 6 == 0", given: [] }
          },
          {
            qVi: "Tìm nghiệm nguyên lớn nhất của bất phương trình $\\frac{x - 5}{-2} \\ge 1$.",
            qEn: "Find the largest integer solution to $\\frac{x - 5}{-2} \\ge 1$.",
            answer: "3",
            solutionVi: "Nhân hai vế với $-2 < 0$ và đổi chiều: $x - 5 \\le -2 \\iff x \\le 3$. Nghiệm nguyên lớn nhất là $3$.",
            solutionEn: "Multiply by $-2 < 0$ and flip: $x - 5 \\le -2 \\Rightarrow x \\le 3$. Largest integer: $3$.",
            engine: { kind: "equation", vars: ["x"], goal: "(x - 5)/(-2) == 1", given: [] }
          },
          {
            qVi: "Với $x < 0$, biết $\\frac{6}{x} \\ge -2$. Tìm giá trị lớn nhất của $x$ thỏa mãn (chú ý dấu của $x$!).",
            qEn: "For $x < 0$, suppose $\\frac{6}{x} \\ge -2$. Find the largest $x$ satisfying this (watch the sign of $x$!).",
            answer: "-3",
            solutionVi: "Vì $x < 0$, nhân hai vế với $x$ phải đổi chiều: $6 \\le -2x \\iff x \\le -3$. Giá trị lớn nhất là $-3$.",
            solutionEn: "Since $x < 0$, multiplying by $x$ flips the sign: $6 \\le -2x \\Rightarrow x \\le -3$. Maximum value: $-3$.",
            engine: { kind: "equation", vars: ["x"], goal: "6/x == -2", given: ["x < 0"] }
          }
        ]
      },
      {
        id: "equality_case",
        vi: "Thiếu dấu bằng xảy ra",
        en: "Equality case missing",
        ruleVi: "Mọi bài tìm GTLN/GTNN hoặc chứng minh bất đẳng thức đều phải chỉ rõ một bộ giá trị cụ thể làm xảy ra dấu bằng.",
        ruleEn: "Always verify and state an explicit point where equality holds in extrema and inequality proofs.",
        patterns: [
          /\b(dau bang|equality case|equality condition|when equality|khong chi ra dau bang|thieu dau bang|missing equality|verify equality|dat duoc dau bang)\b/,
          /\b(gtln|gtnn|min|max|extremum)\b.*\b(dau bang|equality|attained|dat tai)\b/
        ],
        drills: [
          {
            qVi: "Cho $x > 0$, tìm giá trị của $x$ tại đó $x + \\frac{9}{x}$ đạt giá trị nhỏ nhất.",
            qEn: "For $x > 0$, find the value of $x$ where $x + \\frac{9}{x}$ attains its minimum.",
            answer: "3",
            solutionVi: "Theo AM-GM: $x + \\frac{9}{x} \\ge 2\\sqrt{9} = 6$. Dấu bằng xảy ra khi và chỉ khi $x = \\frac{9}{x}$ với $x > 0 \\iff x = 3$.",
            solutionEn: "By AM-GM, $x + 9/x \\ge 6$, with equality iff $x = 9/x$ ($x > 0$), i.e. $x = 3$.",
            engine: { kind: "equation", vars: ["x"], goal: "x == 9/x", given: ["x > 0"] }
          },
          {
            qVi: "Cho $x \\ge 2$. Tìm giá trị nhỏ nhất thực sự của $P = x + \\frac{1}{x}$ (cẩn thận: $x = 1$ không thuộc miền $x \\ge 2$!).",
            qEn: "For $x \\ge 2$, find the true minimum of $P = x + \\frac{1}{x}$ (careful: $x = 1$ is outside $x \\ge 2$!).",
            answer: "5/2",
            solutionVi: "Tách điểm rơi tại $x = 2$: $P = \\frac{x}{4} + \\frac{1}{x} + \\frac{3x}{4} \\ge 1 + \\frac{3}{2} = \\frac{5}{2}$. Dấu bằng tại $x = 2$.",
            solutionEn: "Match equality at $x = 2$: $P = x/4 + 1/x + 3x/4 \\ge 1 + 3/2 = 5/2$, attained at $x = 2$.",
            engine: { kind: "extremum", vars: ["x"], goal: "x + 1/x", sense: "min", given: ["x >= 2"] }
          },
          {
            qVi: "Cho $a + b = 6$. Tìm giá trị của $a$ tại đó $a^2 + b^2$ đạt giá trị nhỏ nhất.",
            qEn: "Given $a + b = 6$, find the value of $a$ where $a^2 + b^2$ attains its minimum.",
            answer: "3",
            solutionVi: "Theo Cauchy–Schwarz: $2(a^2 + b^2) \\ge (a + b)^2 = 36 \\Rightarrow a^2 + b^2 \\ge 18$, dấu bằng khi $a = b = 3$.",
            solutionEn: "By Cauchy-Schwarz, $a^2 + b^2 \\ge (a+b)^2/2 = 18$, equality iff $a = b = 3$.",
            engine: { kind: "equation", vars: ["a"], goal: "a == 6 - a", given: [] }
          }
        ]
      },
      {
        id: "domain_condition",
        vi: "Thiếu điều kiện xác định (ĐKXĐ)",
        en: "Domain / condition (ĐKXĐ) missing",
        ruleVi: "Luôn đặt ĐKXĐ (mẫu ≠ 0, trong căn ≥ 0, trong log > 0) trước khi biến đổi và đối chiếu nghiệm ở bước cuối.",
        ruleEn: "Always state domain conditions (denominators ≠ 0, radicands ≥ 0, log args > 0) and check final roots against them.",
        patterns: [
          /\b(dkxd|dieu kien xac dinh|domain|extraneous|nghiem ngoai lai|mau bang 0|mau so|radicand|trong can|bieu thuc duoi can|doi chieu dieu kien|khong loai nghiem|quen loai nghiem|khong dat dieu kien)\b/,
          /\b(forgot|missing|no)\b.*\b(domain|condition|restriction|check root|x >=|x >|x !=)\b/
        ],
        variantTemplate: {
          q: "Solve $\\sqrt{x + {a}} = x - {b}$ (check the domain condition $x \\ge {b}$!).",
          params: { a: { type: "int", min: 2, max: 8 }, b: { type: "int", min: 1, max: 4 } },
          constraints: ["a + b >= 2"],
          engine: { kind: "equation", vars: ["x"], goal: "sqrt(x + a) == x - b", given: ["x >= b"] },
          solution: "Domain: $x \\ge {b}$. Squaring gives $x + {a} = (x - {b})^2$; keep only the root with $x \\ge {b}$."
        },
        drills: [
          {
            qVi: "Giải phương trình $\\sqrt{x + 2} = x$ (nhớ kiểm tra ĐKXĐ $x \\ge 0$ để loại nghiệm ngoại lai!).",
            qEn: "Solve $\\sqrt{x + 2} = x$ (check $x \\ge 0$ to reject extraneous roots!).",
            answer: "2",
            solutionVi: "ĐK: $x \\ge 0$. Bình phương: $x^2 - x - 2 = 0 \\iff x = 2$ hoặc $x = -1$ (loại vì $x < 0$). Vậy $x = 2$.",
            solutionEn: "Domain: $x \\ge 0$. Squaring gives $x^2 - x - 2 = 0 \\Rightarrow x = 2$ or $x = -1$ (rejected). Answer: $x = 2$.",
            engine: { kind: "equation", vars: ["x"], goal: "sqrt(x + 2) == x", given: ["x >= 0"] }
          },
          {
            qVi: "Giải phương trình $\\frac{x^2 - 4}{x - 2} = 4$ (chú ý ĐKXĐ $x \\ne 2$!). Số nghiệm của phương trình là bao nhiêu?",
            qEn: "How many solutions does $\\frac{x^2 - 4}{x - 2} = 4$ have? (Watch $x \\ne 2$!)",
            answer: "0",
            solutionVi: "ĐKXĐ: $x \\ne 2$. Rút gọn được $x + 2 = 4 \\iff x = 2$ (loại vì vi phạm ĐKXĐ). Vậy có $0$ nghiệm.",
            solutionEn: "Domain: $x \\ne 2$. Simplifying gives $x + 2 = 4 \\Rightarrow x = 2$, excluded by domain! So $0$ solutions.",
            engine: { kind: "equation", vars: ["x"], goal: "(x**2 - 4)/(x - 2) == 4", given: ["x != 2"] }
          },
          {
            qVi: "Giải phương trình $\\sqrt{2x + 3} = x$ (đối chiếu điều kiện $x \\ge 0$).",
            qEn: "Solve $\\sqrt{2x + 3} = x$ (check the condition $x \\ge 0$).",
            answer: "3",
            solutionVi: "ĐK: $x \\ge 0$. Bình phương: $x^2 - 2x - 3 = 0 \\iff x = 3$ (nhận) hoặc $x = -1$ (loại). Vậy $x = 3$.",
            solutionEn: "Domain: $x \\ge 0$. Squaring gives $x^2 - 2x - 3 = 0 \\Rightarrow x = 3$ (kept), $x = -1$ (rejected).",
            engine: { kind: "equation", vars: ["x"], goal: "sqrt(2*x + 3) == x", given: ["x >= 0"] }
          }
        ]
      },
      {
        id: "missing_case",
        vi: "Thiếu trường hợp",
        en: "Missing case",
        ruleVi: "Khi gặp dấu giá trị tuyệt đối, căn bậc hai của bình phương ($\\sqrt{A^2} = |A|$), tham số $a = 0$, hoặc chia cho ẩn: luôn tách đủ mọi trường hợp.",
        ruleEn: "Always split all cases for $|A|$, $\\sqrt{A^2}=|A|$, leading coefficient $a = 0$, or dividing by a variable.",
        patterns: [
          /\b(thieu truong hop|bo sot truong hop|missing case|missed a case|forgot case|other case|khong xet truong hop|truong hop a = 0|a = 0|chia cho x|divide by 0|dividing by zero|x = 0|negative root|nghiem am)\b/,
          /\b(chi xet|only considered|forgot the negative|bo qua truong hop)\b/
        ],
        drills: [
          {
            qVi: "Phương trình $x(x - 3) = 2x$ có tổng tất cả các nghiệm bằng bao nhiêu? (Đừng chia hai vế cho $x$ mà bỏ mất $x = 0$!)",
            qEn: "What is the sum of all solutions to $x(x - 3) = 2x$? (Don't divide by $x$ and lose $x = 0$!)",
            answer: "5",
            solutionVi: "$x(x - 5) = 0 \\iff x = 0$ hoặc $x = 5$. Tổng các nghiệm bằng $0 + 5 = 5$.",
            solutionEn: "$x(x - 5) = 0 \\Rightarrow x = 0$ or $x = 5$. Sum of solutions: $5$.",
            engine: { kind: "equation", vars: ["x"], goal: "x*(x - 3) == 2*x", given: [] }
          },
          {
            qVi: "Có bao nhiêu giá trị của $m$ để phương trình $m x^2 - 2x + 1 = 0$ có ĐÚNG một nghiệm? (Nhớ xét cả trường hợp $m = 0$!)",
            qEn: "How many values of $m$ give $mx^2 - 2x + 1 = 0$ EXACTLY one root? (Remember the case $m = 0$!)",
            answer: "2",
            solutionVi: "TH1: $m = 0 \\Rightarrow -2x + 1 = 0$ có 1 nghiệm $x = 1/2$ (nhận). TH2: $m \\ne 0, \\Delta' = 1 - m = 0 \\iff m = 1$ (nhận). Có $2$ giá trị ($m \\in \\{0, 1\\}$).",
            solutionEn: "Case 1: $m = 0 \\Rightarrow -2x + 1 = 0$ (1 root). Case 2: $m \\ne 0, \\Delta' = 1 - m = 0 \\Rightarrow m = 1$. Total: $2$ values.",
            engine: { kind: "evaluate", vars: [], goal: "2", given: [] }
          },
          {
            qVi: "Tìm số nghiệm của phương trình $|2x - 1| = 5$.",
            qEn: "How many solutions does $|2x - 1| = 5$ have?",
            answer: "2",
            solutionVi: "TH1: $2x - 1 = 5 \\Rightarrow x = 3$. TH2: $2x - 1 = -5 \\Rightarrow x = -2$. Có $2$ nghiệm.",
            solutionEn: "Case 1: $2x - 1 = 5 \\Rightarrow x = 3$. Case 2: $2x - 1 = -5 \\Rightarrow x = -2$. Total: $2$ solutions.",
            engine: { kind: "equation", vars: ["x"], goal: "Abs(2*x - 1) == 5", given: [] }
          }
        ]
      },
      {
        id: "circular",
        vi: "Lập luận vòng tròn",
        en: "Circular argument",
        ruleVi: "Không bao giờ giả sử điều cần chứng minh rồi suy ngược lại; nếu biến đổi tương đương thì phải ghi rõ dấu $\\iff$ ở từng bước.",
        ruleEn: "Never assume what you want to prove; if working backwards, verify every step is reversible ($\\iff$).",
        patterns: [
          /\b(vong tron|circular|begging the question|gia su dieu can chung minh|dung dieu can chung minh|assume.*to prove|assumed what|nguoc chieu suy ra|suy ra dieu dung)\b/
        ],
        drills: [
          {
            qVi: "Bạn An viết: \"Giả sử $a^2 + b^2 \\ge 2ab \\Rightarrow a^2 - 2ab + b^2 \\ge 0 \\Rightarrow (a-b)^2 \\ge 0$ (đúng), vậy đpcm\". Sửa dấu $\\Rightarrow$ thành dấu gì để chứng minh hợp lệ? (Trả lời: iff)",
            qEn: "A student writes: \"Assume $a^2+b^2 \\ge 2ab \\Rightarrow (a-b)^2 \\ge 0$ (true), QED.\" What logical symbol is needed at each step? (Answer: iff)",
            answer: "iff",
            solutionVi: "Phải viết biến đổi tương đương ($\\iff$) hoặc đi ngược từ $(a-b)^2 \\ge 0$ (luôn đúng) suy ra $a^2 + b^2 \\ge 2ab$.",
            solutionEn: "Each step must be an equivalence ($\\iff$), or start from $(a-b)^2 \\ge 0$ and deduce $a^2 + b^2 \\ge 2ab$.",
            engine: null
          },
          {
            qVi: "Xét: \"Giả sử $-1 = 1 \\Rightarrow (-1)^2 = 1^2 \\Rightarrow 1 = 1$ (đúng)\". Bước nào KHÔNG thuận nghịch? (Nhập: 1)",
            qEn: "Consider \"$-1 = 1 \\Rightarrow (-1)^2 = 1^2 \\Rightarrow 1 = 1$ (true)\". Which step is NOT reversible? (Enter: 1)",
            answer: "1",
            solutionVi: "Bước 1 (bình phương hai vế) chỉ là suy ra một chiều, không phải tương đương!",
            solutionEn: "Step 1 (squaring both sides) is one-way only, not an equivalence!",
            engine: null
          },
          {
            qVi: "Để chứng minh $A \\ge B$ không bị vòng tròn, ta nên bắt đầu từ đâu? (Nhập: BDT dung)",
            qEn: "To prove $A \\ge B$ without circularity, start from a known true fact and deduce $A \\ge B$. What is $A - B$ for $A = x^2 + 4, B = 4x$ at $x = 5$?",
            answer: "9",
            solutionVi: "$A - B = (x - 2)^2 \\ge 0$; tại $x = 5$ thì $(5-2)^2 = 9$.",
            solutionEn: "$A - B = (x - 2)^2 \\ge 0$; at $x = 5$, $(5-2)^2 = 9$.",
            engine: { kind: "evaluate", vars: [], goal: "(5 - 2)**2", given: [] }
          }
        ]
      },
      {
        id: "figure_only",
        vi: "Ngộ nhận từ hình vẽ",
        en: "Figure-only argument",
        ruleVi: "Mọi tính chất hình học (thẳng hàng, đồng quy, nội tiếp, nằm giữa) đều phải chứng minh bằng định lý, không nhìn hình để kết luận.",
        ruleEn: "Every geometric claim (collinearity, concyclicity, betweenness, perpendicularity) must be proved from givens, never read off the drawing.",
        patterns: [
          /\b(nhin hinh|tu hinh ve|ngo nhan hinh|theo hinh ve|figure[- ]only|from the diagram|from the figure|from the drawing|looks like|by inspection of the figure|special configuration|chi dung trong hinh ve)\b/
        ],
        drills: [
          {
            qVi: "Trong tam giác $ABC$, để chứng minh 4 điểm $A, B, C, D$ cùng thuộc một đường tròn, tổng hai góc đối $\\angle A + \\angle C$ phải bằng bao nhiêu độ?",
            qEn: "To prove quadrilateral $ABCD$ is cyclic (rather than assuming it from the drawing), what must $\\angle A + \\angle C$ equal in degrees?",
            answer: "180",
            solutionVi: "Phải chứng minh tổng hai góc đối bằng $180^\\circ$ (hoặc hai đỉnh kề cùng nhìn một cạnh dưới hai góc bằng nhau).",
            solutionEn: "Prove opposite angles sum to $180^\\circ$ (or equal angles subtending the same segment).",
            engine: { kind: "evaluate", vars: [], goal: "180", given: [] }
          },
          {
            qVi: "Tam giác $ABC$ có $AB = 5, AC = 12, BC = 13$. Góc nào bằng $90^\\circ$? Tính $AB^2 + AC^2$.",
            qEn: "Triangle $ABC$ has $AB = 5, AC = 12, BC = 13$. Compute $AB^2 + AC^2$ to justify $\\angle A = 90^\\circ$ by converse Pythagoras.",
            answer: "169",
            solutionVi: "Vì $AB^2 + AC^2 = 25 + 144 = 169 = 13^2 = BC^2$, theo định lý Pytago đảo thì $\\angle A = 90^\\circ$.",
            solutionEn: "Since $5^2 + 12^2 = 169 = 13^2$, converse Pythagoras proves $\\angle A = 90^\\circ$.",
            engine: { kind: "evaluate", vars: [], goal: "5**2 + 12**2", given: [] }
          },
          {
            qVi: "Để chứng minh 3 điểm $A, B, C$ thẳng hàng mà không nhìn hình, ta có thể chứng minh $\\angle ABD + \\angle DBC$ bằng bao nhiêu độ?",
            qEn: "To prove $A, B, C$ are collinear without relying on the sketch, what sum $\\angle ABD + \\angle DBC$ (in degrees) suffices?",
            answer: "180",
            solutionVi: "Chứng minh hai tia $BA, BC$ đối nhau bằng cách chứng minh $\\angle ABD + \\angle DBC = 180^\\circ$.",
            solutionEn: "Show $\\angle ABD + \\angle DBC = 180^\\circ$ (supplementary adjacent angles).",
            engine: { kind: "evaluate", vars: [], goal: "180", given: [] }
          }
        ]
      },
      {
        id: "unjustified_step",
        vi: "Bước nhảy chưa chứng minh",
        en: "Unjustified step",
        ruleVi: "Mỗi bước suy luận quan trọng phải nêu rõ định lý, bất đẳng thức hoặc lý do áp dụng — không nhảy tắt qua kết luận.",
        ruleEn: "State the theorem, identity, or algebra justification for every non-trivial step instead of jumping straight to a claim.",
        patterns: [
          /\b(nhay buoc|chua chung minh|khong chung minh|khong giai thich|thieu giai thich|unjustified|without proof|without justification|skipped step|leapt to|no justification|assertion without|chua co can cu|khong neu ly do|engine.*false|counterexample)\b/
        ],
        drills: [
          {
            qVi: "Cho $a, b > 0$. Để chuyển từ $(a - b)^2 \\ge 0$ sang $a^2 + b^2 \\ge 2ab$, cần cộng thêm gì vào hai vế? (Nhập: 2ab)",
            qEn: "To justify going from $(a-b)^2 \\ge 0$ to $a^2 + b^2 \\ge 2ab$, what expression do you add to both sides? (Answer: 2ab)",
            answer: "2ab",
            solutionVi: "Khai triển $(a-b)^2 = a^2 - 2ab + b^2 \\ge 0$, cộng $2ab$ vào hai vế được $a^2 + b^2 \\ge 2ab$.",
            solutionEn: "Expand $a^2 - 2ab + b^2 \\ge 0$ and add $2ab$ to both sides.",
            engine: null
          },
          {
            qVi: "Tìm giá trị của $(3 + 4)^2 - (3^2 + 4^2)$ để thấy rõ $(a+b)^2 \\ne a^2 + b^2$.",
            qEn: "Compute $(3 + 4)^2 - (3^2 + 4^2)$ to verify why $(a+b)^2 \\ne a^2 + b^2$.",
            answer: "24",
            solutionVi: "$(3+4)^2 - (9+16) = 49 - 25 = 24 = 2 \\cdot 3 \\cdot 4$.",
            solutionEn: "$49 - 25 = 24 = 2 \\cdot 3 \\cdot 4$.",
            engine: { kind: "evaluate", vars: [], goal: "(3 + 4)**2 - (3**2 + 4**2)", given: [] }
          },
          {
            qVi: "Tính giá trị $a^3 + b^3$ khi $a + b = 5$ và $ab = 6$ (ghi rõ hằng đẳng thức!).",
            qEn: "Compute $a^3 + b^3$ given $a + b = 5$ and $ab = 6$ (justify via the identity!).",
            answer: "35",
            solutionVi: "$a^3 + b^3 = (a+b)^3 - 3ab(a+b) = 125 - 90 = 35$.",
            solutionEn: "$a^3 + b^3 = (a+b)^3 - 3ab(a+b) = 125 - 90 = 35$.",
            engine: { kind: "evaluate", vars: [], goal: "5**3 - 3*6*5", given: [] }
          }
        ]
      },
      {
        id: "arithmetic",
        vi: "Nhầm lẫn tính toán",
        en: "Arithmetic / algebra slip",
        ruleVi: "Thay ngược đáp số hoặc một giá trị thử vào biểu thức ban đầu để bắt ngay lỗi dấu và lỗi tính nhẩm.",
        ruleEn: "Plug your result (or a test number) back into the original expression to catch sign and arithmetic slips immediately.",
        patterns: [
          /\b(tinh nham|tinh sai|sai dau(?! ngoac)|nham dau|cong sai|tru sai|nhan sai|chia sai|rut gon sai|khai trien sai|arithmetic|calculation|computational|sign error|miscalculat\w*|algebra slip|wrong number|silly mistake|nham so)\b/
        ],
        drills: [
          {
            qVi: "Tính chính xác giá trị của $2(x - 3) - 3(2 - x)$ tại $x = 4$ (cẩn thận dấu trừ trước ngoặc!).",
            qEn: "Evaluate $2(x - 3) - 3(2 - x)$ at $x = 4$ (watch the minus sign distributing into parentheses!).",
            answer: "8",
            solutionVi: "$2(4-3) - 3(2-4) = 2(1) - 3(-2) = 2 + 6 = 8$.",
            solutionEn: "$2(1) - 3(-2) = 2 + 6 = 8$.",
            engine: { kind: "evaluate", vars: [], goal: "2*(4 - 3) - 3*(2 - 4)", given: [] }
          },
          {
            qVi: "Giải phương trình $5 - 2(x - 1) = 3x + 2$.",
            qEn: "Solve $5 - 2(x - 1) = 3x + 2$.",
            answer: "1",
            solutionVi: "$5 - 2x + 2 = 3x + 2 \\iff 5 = 5x \\iff x = 1$. Thử lại: $5 - 0 = 5 = 3 + 2$ (đúng).",
            solutionEn: "$7 - 2x = 3x + 2 \\Rightarrow 5x = 5 \\Rightarrow x = 1$. Check: $5 - 0 = 5$.",
            engine: { kind: "equation", vars: ["x"], goal: "5 - 2*(x - 1) == 3*x + 2", given: [] }
          },
          {
            qVi: "Tính $(-2)^3 - (-3)^2 + 5$.",
            qEn: "Evaluate $(-2)^3 - (-3)^2 + 5$.",
            answer: "-12",
            solutionVi: "$(-2)^3 = -8$, $(-3)^2 = 9$, nên $-8 - 9 + 5 = -12$.",
            solutionEn: "$-8 - 9 + 5 = -12$.",
            engine: { kind: "evaluate", vars: [], goal: "(-2)**3 - (-3)**2 + 5", given: [] }
          }
        ]
      },
      {
        id: "notation",
        vi: "Sai ký hiệu / trình bày",
        en: "Notation / formatting error",
        ruleVi: "Phân biệt rõ ký hiệu $\\Rightarrow$ và $\\iff$, tập hợp $\\{\\dots\\}$ và khoảng $(\\dots)$, dấu ngoặc và tên biến nhất quán.",
        ruleEn: "Distinguish $\\Rightarrow$ vs $\\iff$, sets $\\{\\dots\\}$ vs intervals $(\\dots)$, brackets, and consistent variable names.",
        patterns: [
          /\b(ky hieu|ki hieu|trinh bay|notation|formatting|symbol|dau ngoac|bracket|parenthes|viet nham ten|wrong variable|typo|inconsistent symbol|interval notation)\b/
        ],
        drills: [
          {
            qVi: "Tập nghiệm của phương trình $x^2 = 9$ có bao nhiêu phần tử? (Viết bằng ngoặc nhọn $S = \\{-3; 3\\}$, không viết khoảng $(-3; 3)$!)",
            qEn: "How many elements are in the solution set of $x^2 = 9$? (Write braces $\\{-3, 3\\}$, not interval $(-3, 3)$!)",
            answer: "2",
            solutionVi: "Có đúng $2$ phần tử là $-3$ và $3$, ký hiệu $S = \\{-3; 3\\}$.",
            solutionEn: "Exactly $2$ elements: $S = \\{-3, 3\\}$.",
            engine: { kind: "evaluate", vars: [], goal: "2", given: [] }
          },
          {
            qVi: "Trong bất phương trình $x \\ge 4$, giá trị nhỏ nhất của $x$ là bao nhiêu? (Dùng ngoặc vuông $[4; +\\infty)$, không dùng $(4; +\\infty)$!)",
            qEn: "In $x \\ge 4$, what is the smallest allowed $x$? (Use closed bracket $[4, \\infty)$, not open $(4, \\infty)$!)",
            answer: "4",
            solutionVi: "Vì có dấu bằng nên $4$ thuộc tập nghiệm $[4; +\\infty)$.",
            solutionEn: "Since $4$ is included, the interval is $[4, \\infty)$ and the minimum is $4$.",
            engine: { kind: "evaluate", vars: [], goal: "4", given: [] }
          },
          {
            qVi: "Tính $-3^2$ (khác với $(-3)^2$!).",
            qEn: "Evaluate $-3^2$ (note the difference from $(-3)^2$!).",
            answer: "-9",
            solutionVi: "$-3^2 = -(3^2) = -9$, còn $(-3)^2 = 9$. Luôn đóng ngoặc khi bình phương số âm.",
            solutionEn: "$-3^2 = -(3^2) = -9$, whereas $(-3)^2 = 9$.",
            engine: { kind: "evaluate", vars: [], goal: "-3**2", given: [] }
          }
        ]
      }
    ],

    _norm(s) {
      return String(s || "")
        .replace(/[Δδ]/g, " delta ").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/≠/g, "!=")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .toLowerCase().replace(/[^a-z0-9>=<!]+/g, " ").trim();
    },

    tagMeta(id) {
      return this.TAXONOMY.find((t) => t.id === id) || null;
    },

    tagLabel(id, vi) {
      const m = this.tagMeta(id);
      if (!m) return String(id || "");
      return (vi === undefined ? (typeof uiVi === "function" ? uiVi() : false) : vi) ? m.vi : m.en;
    },

    ruleCard(id, vi) {
      const m = this.tagMeta(id);
      if (!m) return "";
      return (vi === undefined ? (typeof uiVi === "function" ? uiVi() : false) : vi) ? m.ruleVi : m.ruleEn;
    },

    // Rule-first classifier (0 Claude calls!). Returns tag id or null if unmapped.
    classifyRule(text, kind) {
      const raw = String(text || "");
      const norm = this._norm(raw);
      const k = String(kind || "").toLowerCase().trim();
      if (!norm && !k) return null;

      // 1. High-precision regex pass in taxonomy priority order (specific tags first)
      for (let i = 0; i < this.TAXONOMY.length; i++) {
        const entry = this.TAXONOMY[i];
        if (entry.patterns.some((re) => re.test(norm))) return entry.id;
      }

      // 2. Fallback to structured Grading Works `kind` when text had no stronger specific keyword
      if (k === "calculation") return "arithmetic";
      if (k === "missing case" || k === "missing_case") return "missing_case";
      if (k === "notation") return "notation";
      return null;
    },

    // Batch classifier: rules first, then ONE light Claude call ONLY for unmapped items
    async classifyBatch(items, lang, askFn) {
      const list = Array.isArray(items) ? items : [];
      const out = list.map((it) => {
        const text = typeof it === "string" ? it : (it && (it.text || it.say || it.reason || it.missing) || "");
        const kind = typeof it === "object" && it ? (it.kind || "") : "";
        const tag = this.classifyRule(text, kind);
        return { item: it, text, kind, tag, byRule: !!tag };
      });

      const unmapped = out.filter((x) => !x.tag && x.text.trim());
      const caller = askFn || (typeof sample !== "undefined" ? sample : null);
      if (unmapped.length && caller) {
        const validIds = this.TAXONOMY.map((t) => t.id);
        const prompt = [
          "Classify each student math mistake into EXACTLY ONE of these 10 tags:",
          validIds.join(", "),
          "",
          "MISTAKES:",
          unmapped.map((u, idx) => (idx + 1) + ". [" + (u.kind || "other") + "] " + u.text.slice(0, 220)).join("\n"),
          "",
          'OUTPUT only JSON inside <tags>...</tags>: <tags>["tag1", "tag2", ...]</tags>'
        ].join("\n");
        try {
          const opts = typeof lightOpts === "function" ? lightOpts({ effort: "low", cache: false, schema: typeof SCHEMAS !== "undefined" ? SCHEMAS.tags : undefined }) : {};
          const res = await caller(prompt, opts);
          const rawText = (res && res.text) || String(res || "");
          const arr = typeof parseJsonTag === "function" ? parseJsonTag(rawText, "tags") : (() => {
            const m = rawText.match(/<tags>([\s\S]*?)<\/tags>/i);
            try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; }
          })();
          if (Array.isArray(arr)) {
            unmapped.forEach((u, idx) => {
              const cand = String(arr[idx] || "").trim();
              if (validIds.includes(cand)) u.tag = cand;
            });
          }
        } catch (e) {}
      }

      out.forEach((x) => { if (!x.tag && x.text.trim()) x.tag = "unjustified_step"; });
      return out;
    },

    // Ingest raw mistake items from any of the 5 sources into Learner.mistakes
    async ingest(items, source, lang, askFn) {
      const clean = (items || []).filter((it) => {
        const t = typeof it === "string" ? it : (it && (it.text || it.say || it.reason || it.missing) || "");
        return String(t || "").trim().length > 0;
      });
      if (!clean.length) return [];
      const classified = await this.classifyBatch(clean, lang, askFn);
      const L = typeof Learner !== "undefined" ? Learner : null;
      classified.forEach((c) => {
        if (c.tag && L && L.recordMistake) L.recordMistake(c.tag, c.text, source || "unknown");
      });
      if (typeof renderHub === "function" && typeof el !== "undefined" && el && el.pageHub && !el.pageHub.hidden) {
        this.renderHubSection();
      }
      return classified;
    },

    // Source 1: Grade my work (mistakes + FALSE steps + review flags)
    ingestGradeWork(R, G) {
      if (!G || !G.result) return Promise.resolve([]);
      const items = [];
      (G.result.parts || []).forEach((p) => {
        (p.mistakes || []).forEach((m) => items.push({ text: m.what || m.text || String(m), kind: m.kind || "" }));
      });
      (G.steps || []).forEach((st) => {
        if (st && st.status === "false") items.push({ text: (st.say || "") + (st.note ? " — " + st.note : ""), kind: "logic" });
      });
      if (typeof gradeReview === "function") {
        try {
          (gradeReview(G) || []).forEach((fl) => {
            if (fl && fl.reason) items.push({ text: fl.reason, kind: fl.kind || "" });
          });
        } catch (e) {}
      }
      return this.ingest(items, "grade_work", R && R.ctx && R.ctx.lang);
    },

    // Source 2: Grading works (mistakes + review flags)
    ingestGw(test, st) {
      if (!st || !st.result) return Promise.resolve([]);
      const items = [];
      (st.result.questions || []).forEach((qItem) => {
        (qItem.mistakes || []).forEach((m) => items.push({ text: m.what || m.text || String(m), kind: m.kind || "" }));
      });
      if (typeof gwReview === "function") {
        try {
          (gwReview(test, st) || []).forEach((fl) => {
            if (fl && fl.reason) items.push({ text: fl.reason, kind: fl.kind || "" });
          });
        } catch (e) {}
      }
      return this.ingest(items, "grading_works", "vi");
    },

    // Source 3: Practice results' `missing`
    ingestPractice(R, item, g) {
      if (!g) return Promise.resolve([]);
      const items = [];
      if (g.missing && String(g.missing).trim()) items.push({ text: g.missing, kind: "" });
      if (g.engine === "wrong" && g.feedback) items.push({ text: g.feedback, kind: "calculation" });
      return this.ingest(items, "practice", R && R.ctx && R.ctx.lang);
    },

    // Source 4: Step-check FALSE lines on student work
    ingestSteps(steps, source) {
      const items = (steps || []).filter((st) => st && st.status === "false")
        .map((st) => ({ text: (st.say || "") + (st.note ? " — " + st.note : ""), kind: "logic" }));
      return this.ingest(items, source || "step_check");
    },

    async init() {
      this.drills = {};
      if (typeof Store === "undefined" || !Store || Store.mode === "none") return;
      try {
        const res = await Store.readKV("drills-v1");
        const v = res && res.ok ? res.v : null;
        if (v && v.version === this.VERSION && v.drills && typeof v.drills === "object") {
          this.drills = v.drills;
        }
      } catch (e) {}
    },

    saveSoon() {
      if (typeof Store === "undefined" || !Store || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const keys = Object.keys(this.drills);
        while (keys.length > this.MAX_DRILLS) delete this.drills[keys.shift()];
        const payload = { version: this.VERSION, drills: this.drills };
        if (typeof byteSize === "function" && byteSize(payload) > this.MAX_BYTES) {
          const ks = Object.keys(this.drills);
          while (ks.length > 3 && byteSize({ version: this.VERSION, drills: this.drills }) > this.MAX_BYTES) {
            delete this.drills[ks.shift()];
          }
        }
        Store.setKV("drills-v1", { version: this.VERSION, drills: this.drills });
      }, 400);
    },

    repeatingTags(days, minCount, now) {
      const L = typeof Learner !== "undefined" ? Learner : null;
      if (!L || !L.mistakes) return [];
      const cutoff = (now || Date.now()) - (days || 14) * 86400000;
      const minC = minCount || 2;
      const out = [];
      for (const m of L.mistakes.values()) {
        const recentCount = (m.recent || []).filter((ts) => ts >= cutoff).length;
        if (recentCount >= minC) out.push(Object.assign({}, m, { recentCount }));
      }
      out.sort((a, b) => b.recentCount - a.recentCount || b.lastAt - a.lastAt);
      return out;
    },

    // Build a targeted drill: 1-line rule card + 3 short trap items (prefers Job 13 Variants, 0 Claude calls)
    async buildDrill(tag, opts) {
      const meta = this.tagMeta(tag);
      if (!meta) return null;
      const vi = (opts && opts.vi !== undefined) ? opts.vi : (typeof uiVi === "function" ? uiVi() : false);
      let items = [];
      let source = "seed";

      // 1. Prefer Job 13 engine-made variants when available (0 Claude calls, 100% engine-verified)
      if (meta.variantTemplate && typeof Variants !== "undefined" && Variants && Variants.fromTemplate && typeof ALG !== "undefined" && ALG.state !== "failed") {
        try {
          const gen = (await Variants.fromTemplate(meta.variantTemplate, 3, Date.now() % 100000)).filter((v) => v && v.q && !v.answer_only);
          if (gen.length >= 2) {
            items = gen.slice(0, 3).map((v) => ({
              q: v.q, answer: v.answer || "", solution: v.solution || "", engine: v.engine || null, keyCheck: "checked"
            }));
            source = "variants";
          }
        } catch (e) {}
      }

      // 2. Fall back to curated seed trap items (verify computable ones with ALG.run when available; drop wrong per Rule 3)
      if (items.length < 3) {
        const seeds = (meta.drills || []).map((d) => ({
          q: vi ? d.qVi : d.qEn,
          answer: d.answer,
          solution: vi ? d.solutionVi : d.solutionEn,
          engine: d.engine || null,
          keyCheck: d.engine ? "unchecked" : "n/a"
        }));
        if (typeof ALG !== "undefined" && ALG && ALG.state !== "failed" && typeof claimFor === "function") {
          const engTasks = [];
          const engIdx = [];
          seeds.forEach((it, idx) => {
            if (it.engine) {
              const cl = claimFor(it.engine, it.answer);
              engTasks.push(Object.assign({ id: "dr" + idx }, it.engine, cl ? { claim: cl } : {}));
              engIdx.push(idx);
            }
          });
          if (engTasks.length) {
            try {
              const out = await ALG.run({ mode: "solve", tasks: engTasks, seconds: 15 }, 40000);
              engIdx.forEach((si, j) => {
                const r = out && out.results && out.results[j];
                if (!r) return;
                const cc = r.claim_check;
                const bad = (r.status === "false") || (cc && ((cc.invalid && cc.invalid.length) || cc.matches === false));
                seeds[si].keyCheck = bad ? "wrong" : "checked";
              });
            } catch (e) {}
          }
        }
        const safeSeeds = seeds.filter((it) => it.keyCheck !== "wrong");
        items = items.concat(safeSeeds).slice(0, 3);
      }

      const drill = {
        tag,
        title: vi ? meta.vi : meta.en,
        rule: vi ? meta.ruleVi : meta.ruleEn,
        items,
        source,
        createdAt: Date.now(),
        answers: {}
      };
      this.drills[tag] = drill;
      this.activeTag = tag;
      this.saveSoon();
      return drill;
    },

    renderHubSection() {
      const sec = typeof q === "function" ? q("#hubMistakesSec") : null;
      if (!sec) return;
      const vi = typeof uiVi === "function" ? uiVi() : false;
      const titleEl = q("#hubMistakesTitle");
      if (titleEl) titleEl.textContent = vi ? "Lỗi hay gặp" : "Your common mistakes";
      const listEl = q("#hubMistakesList");
      const emptyEl = q("#hubMistakesEmpty");
      const boxEl = q("#hubDrillBox");
      if (!listEl) return;

      const L = typeof Learner !== "undefined" ? Learner : null;
      const entries = L && L.mistakes ? [...L.mistakes.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt) : [];
      const repSet = new Set(this.repeatingTags(14, 2).map((x) => x.tag));

      listEl.innerHTML = "";
      if (emptyEl) {
        emptyEl.hidden = entries.length > 0;
        emptyEl.textContent = vi
          ? "Chưa ghi nhận lỗi nào. Lỗi từ Chấm bài, Luyện tập và Kiểm tra bước giải sẽ tự gom về đây."
          : "No mistakes logged yet. Errors from Grading, Practice, and step checks are collected here automatically.";
      }

      entries.forEach((m) => {
        const row = document.createElement("div");
        row.className = "card mistake-row";
        row.dataset.tag = m.tag;
        const head = document.createElement("div");
        head.className = "coach-actions";
        const info = document.createElement("div");
        info.className = "grow";
        const nm = document.createElement("strong");
        nm.textContent = this.tagLabel(m.tag, vi);
        const cnt = document.createElement("span");
        cnt.className = "badge";
        cnt.textContent = m.count + (vi ? " lần" : (m.count === 1 ? " time" : " times"));
        info.append(nm, document.createTextNode(" "), cnt);
        if (repSet.has(m.tag)) {
          const rb = document.createElement("span");
          rb.className = "badge fixed";
          rb.textContent = vi ? "Lặp lại · nên luyện" : "Repeating · drill ready";
          info.append(document.createTextNode(" "), rb);
        }
        const ex = m.examples && m.examples[m.examples.length - 1];
        if (ex && ex.text) {
          const p = document.createElement("div");
          p.className = "footnote";
          p.textContent = ex.text;
          info.appendChild(p);
        }
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "primary small"; btn.dataset.act = "mistake-drill";
        btn.textContent = vi ? "Luyện lỗi này (0 lượt " + BRAND + ")" : "Drill this (0 " + BRAND + " calls)";
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          await this.buildDrill(m.tag, { vi });
          btn.disabled = false;
          this.renderHubSection();
        });
        head.append(info, btn);
        row.appendChild(head);
        listEl.appendChild(row);
      });

      // Active drill panel
      if (boxEl) {
        const dr = this.activeTag && this.drills[this.activeTag];
        boxEl.hidden = !dr;
        if (dr) {
          boxEl.innerHTML = "";
          const top = document.createElement("div");
          top.className = "coach-actions";
          const h = document.createElement("h3");
          h.className = "grow";
          h.textContent = (vi ? "Bài luyện sửa lỗi: " : "Targeted drill: ") + dr.title;
          const closeB = document.createElement("button");
          closeB.type = "button"; closeB.className = "ghost small";
          closeB.textContent = vi ? "Đóng" : "Close";
          closeB.addEventListener("click", () => { this.activeTag = null; this.renderHubSection(); });
          top.append(h, closeB);
          boxEl.appendChild(top);

          // One-line rule card
          const ruleCard = document.createElement("div");
          ruleCard.className = "banner drill-rule";
          ruleCard.textContent = (vi ? "Quy tắc vàng: " : "Rule card: ") + dr.rule;
          boxEl.appendChild(ruleCard);

          dr.answers = dr.answers || {};
          (dr.items || []).forEach((it, idx) => {
            const itemBox = document.createElement("div");
            itemBox.className = "pr-item";
            const qd = document.createElement("div");
            qd.className = "md";
            if (typeof setMD === "function") setMD(qd, "**" + (idx + 1) + ".** " + it.q);
            else qd.textContent = (idx + 1) + ". " + it.q;
            const A = (dr.answers[idx] = dr.answers[idx] || {});
            const inp = document.createElement("input");
            inp.type = "text"; inp.value = A.text || "";
            inp.placeholder = vi ? "Nhập đáp số…" : "Enter your answer…";
            inp.addEventListener("input", () => { A.text = inp.value; });
            const chk = document.createElement("button");
            chk.type = "button"; chk.className = "primary small";
            chk.textContent = vi ? "Kiểm tra" : "Check";
            chk.addEventListener("click", () => {
              const got = String(inp.value || "").replace(/\$/g, "").replace(/\s+/g, "").toLowerCase();
              const exp = String(it.answer || "").replace(/\$/g, "").replace(/\s+/g, "").toLowerCase();
              A.checked = true;
              A.correct = !!exp && (got === exp || got.replace(",", ".") === exp);
              this.saveSoon();
              this.renderHubSection();
            });
            const row = document.createElement("div");
            row.className = "coach-actions";
            row.append(inp, chk);
            itemBox.append(qd, row);
            if (A.checked) {
              const fb = document.createElement("div");
              fb.className = "md footnote";
              const msg = (A.correct ? (vi ? "**Đúng rồi!** " : "**Correct!** ") : (vi ? "**Chưa đúng** (đáp số: $" + it.answer + "$). " : "**Not quite** (answer: $" + it.answer + "$). ")) + (it.solution || "");
              if (typeof setMD === "function") setMD(fb, msg);
              else fb.textContent = msg;
              itemBox.appendChild(fb);
            }
            boxEl.appendChild(itemBox);
          });
        }
      }
    }
  };
