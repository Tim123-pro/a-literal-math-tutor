"""Named inequality theorems from IneqMath (https://github.com/lupantech/ineqmath, training data theorem
annotations), data licence CC BY-SA 4.0 (Pan Lu et al., "Solving Inequality Proofs with Large Language Models",
NeurIPS 2025). This file is a copy of that data and stays under CC BY-SA 4.0. 32 of the 83 theorems (the ones
present in the public repository; the full theorems.json is on Hugging Face).
"""
THEOREMS = [{'id': 'Theorem 2',
  'category': 'Inequality Between Means',
  'names': ['am-gm (arithmetic mean-geometric mean) inequality', 'am-gm'],
  'statement': 'If $a_{1}, a_{2}, \\ldots, a_{n}$ are nonnegative real numbers, then\n'
               '\n'
               '$$\n'
               '\\frac{1}{n} \\sum_{i=1}^{n} a_{i} \\geq\\left(a_{1} a_{2} \\ldots a_{n}\\right)^{\\frac{1}{n}}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{1}=a_{2}=\\ldots=a_{n}$. This inequality is a special case of the Power Mean Inequality.'},
 {'id': 'Theorem 5',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ["cauchy-schwarz's inequality", 'cauchy-schwarz'],
  'statement': 'For any real numbers $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}, \\ldots, b_{n}$\n'
               '\n'
               '$$\n'
               '\\begin{gathered}\n'
               '\\left(a_{1}^{2}+a_{2}^{2}+\\ldots+a_{n}^{2}\\right)\\left(b_{1}^{2}+b_{2}^{2}+\\ldots+b_{n}^{2}\\right) \\geq \\\\\n'
               '\\geq\\left(a_{1} b_{1}+a_{2} b_{2}+\\ldots+a_{n} b_{n}\\right)^{2}\n'
               '\\end{gathered}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{i}$ and $b_{i}$ are proportional, $i=1,2, \\ldots, n$.'},
 {'id': 'Theorem 7',
  'category': "Chebishev's Inequality",
  'names': ["chebyshev's inequality", 'chebyshev'],
  'statement': 'If $a_{1} \\leq a_{2} \\leq \\ldots \\leq a_{n}$ and $b_{1}, b_{2}, \\ldots, b_{n}$ are real numbers, then\n'
               '1)If $b_{1} \\leq b_{2} \\leq \\ldots \\leq b_{n}$ then $\\sum_{i=1}^{n} a_{i} b_{i} \\geq '
               '\\frac{1}{n}\\left(\\sum_{i=1}^{n} a_{i}\\right) \\cdot\\left(\\sum_{i=1}^{n} b_{i}\\right)$;\n'
               '2)If $b_{1} \\geq b_{2} \\geq \\ldots \\geq b_{n}$ then $\\sum_{i=1}^{n} a_{i} b_{i} \\leq '
               '\\frac{1}{n}\\left(\\sum_{i=1}^{n} a_{i}\\right) \\cdot\\left(\\sum_{i=1}^{n} b_{i}\\right)$;'},
 {'id': 'Theorem 8',
  'category': "Chebishev's Inequality",
  'names': ["chebyshev's inequality for integrals"],
  'statement': 'If $a, b$ are real numbers, $a<b$, and $f, g:[a, b] \\rightarrow R$ are integrable functions and having the same '
               'monotonicity, then\n'
               '\n'
               '$$\n'
               '(b-a) \\int_{a}^{b} f(x) g(x) d x \\geq \\int_{a}^{b} f(x) d x \\cdot \\int_{a}^{b} g(x) d x\n'
               '$$\n'
               '\n'
               'and if one is increasing, while the other is decreasing the reversed inequality is true.'},
 {'id': 'Theorem 11',
  'category': 'Cyclic Sum',
  'names': ['cyclic sum'],
  'statement': 'Let $n$ be a positive integer. Given a function $f$ of $n$ variables, define the cyclic sum of variables $\\left(x_{1}, '
               'x_{2}, \\ldots, x_{n}\\right)$ as\n'
               '\n'
               '$$\n'
               '\\begin{gathered}\n'
               '\\sum_{c y c} f\\left(x_{1}, x_{3}, \\ldots, x_{n}\\right)=f\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)+f\\left(x_{2}, '
               'x_{3}, \\ldots, x_{n}, x_{1}\\right) \\\\\n'
               '+\\ldots+f\\left(a_{n}, a_{1}, a_{2}, \\ldots, a_{n-1}\\right)\n'
               '\\end{gathered}\n'
               '$$'},
 {'id': 'Theorem 13',
  'category': 'Huygens Inequality',
  'names': ['huygens inequality'],
  'statement': 'If $p_{1}, p_{2}, \\ldots, p_{n}, a_{1}, a_{2}, \\ldots, a_{n}, b_{1}, b_{2}, \\ldots, b_{n}$ are positive real numbers '
               'with $p_{1}+p_{2}+\\ldots+p_{n}=1$, then\n'
               '\n'
               '$$\n'
               '\\prod_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{p_{i}} \\geq \\prod_{i=1}^{n} a_{i}^{p_{i}}+\\prod_{i=1}^{n} b_{i}^{p_{i}}\n'
               '$$'},
 {'id': 'Theorem 20',
  'category': "Turkevici's Inequality",
  'names': ["turkevici's inequality", 'turkevici'],
  'statement': 'For any positive real numbers $x, y, z, t$,\n'
               '\n'
               '$$\n'
               'x^{4}+y^{4}+z^{4}+t^{4}+2 x y z t \\geq x^{2} y^{2}+y^{2} z^{2}+z^{2} t^{2}+t^{2} x^{2}+x^{2} z^{2}+y^{2} t^{2}\n'
               '$$'},
 {'id': 'Theorem 23',
  'category': 'Inequality Between Means',
  'names': [],
  'statement': 'Let $a, b, c \\in \\mathbb{R}^{+}$, and let us denote\n'
               '$$\n'
               '\\begin{aligned}\n'
               'Q M & =\\sqrt{\\frac{a^{2}+b^{2}+c^{2}}{3}}, \\quad A M=\\frac{a+b+c}{3}, \\quad G M=\\sqrt[3]{a b c} \\text { and } \\\\\n'
               'H M & =\\frac{3}{\\frac{1}{a}+\\frac{1}{b}+\\frac{1}{c}}\n'
               '\\end{aligned}\n'
               '$$\n'
               '\n'
               'Then\n'
               '$$\n'
               'Q M \\geq A M \\geq G M \\geq H M\n'
               '$$\n'
               '\n'
               'Equalities occur if and only if $a=b=c$.'},
 {'id': 'Theorem 25',
  'category': "Bernoulli's Inequality",
  'names': ["bernoulli's inequality"],
  'statement': 'Let $n \\in \\mathbb{N}$ and $x>-1$. Then $(1+x)^{n} \\geq 1+n x$'},
 {'id': 'Theorem 26',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ['cauchy-schwarz inequality'],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}$, $\\ldots, b_{n}$ be real numbers. Then we have\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n} a_{i}^{2}\\right)\\left(\\sum_{i=1}^{n} b_{i}^{2}\\right) \\geq\\left(\\sum_{i=1}^{n} a_{i} '
               'b_{i}\\right)^{2}\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\left(a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2}\\right)\\left(b_{1}^{2}+b_{2}^{2}+\\cdots+b_{n}^{2}\\right) \\geq\\left(a_{1} '
               'b_{1}+a_{2} b_{2}+\\cdots+a_{n} b_{n}\\right)^{2}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if the sequences $\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ and $\\left(b_{1}, '
               'b_{2}\\right.$, $\\ldots, b_{n}$ ) are proportional, i.e. '
               '$\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 28',
  'category': "Chebishev's Inequality",
  'names': ["chebishev's inequality"],
  'statement': 'Let $a_{1} \\leq a_{2} \\leq \\cdots \\leq a_{n}$ and $b_{1} \\leq b_{2} \\leq$ $\\cdots \\leq b_{n}$ be real numbers. '
               'Then we have\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n} a_{i}\\right)\\left(\\sum_{i=1}^{n} b_{i}\\right) \\leq n \\sum_{i=1}^{n} a_{i} b_{i}\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)\\left(b_{1}+b_{2}+\\cdots+b_{n}\\right) \\leq n\\left(a_{1} b_{1}+a_{2} '
               'b_{2}+\\cdots+a_{n} b_{n}\\right)\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $a_{1}=a_{2}=\\cdots=a_{n}$ or $b_{1}=b_{2}=\\cdots=b_{n}$.'},
 {'id': 'Theorem 29',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be real numbers such that $b_{1}, b_{2}, \\ldots, '
               'b_{n}>0$. Then\n'
               '$$\n'
               '\\frac{a_{1}^{2}}{b_{1}}+\\frac{a_{2}^{2}}{b_{2}}+\\cdots+\\frac{a_{n}^{2}}{b_{n}} \\geq '
               '\\frac{\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)^{2}}{b_{1}+b_{2}+\\cdots+b_{n}}\n'
               '$$\n'
               'with equality if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 30',
  'category': "Suranyi's Inequality",
  'names': ["surányi's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ be non-negative real numbers, and let $n$ be a positive integer. Then\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& (n-1)\\left(a_{1}^{n}+a_{2}^{n}+\\cdots+a_{n}^{n}\\right)+n a_{1} a_{2} \\cdots a_{n} \\\\\n'
               '& \\quad \\geq\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)\\left(a_{1}^{n-1}+a_{2}^{n-1}+\\cdots+a_{n}^{n-1}\\right)\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 32',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a, b, c$ and $x, y, z$ be positive real numbers. Then\n'
               '$$\n'
               '\\frac{x}{y+z}(b+c)+\\frac{y}{z+x}(c+a)+\\frac{z}{x+y}(a+b) \\geq \\sqrt{3(a b+b c+c a)}\n'
               '$$'},
 {'id': 'Theorem 35',
  'category': 'Inequality Between Means',
  'names': ['mean inequalities'],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ be positive real numbers. The numbers\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& Q M=\\sqrt{\\frac{a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2}}{n}}, \\quad A M=\\frac{a_{1}+a_{2}+\\cdots+a_{n}}{n} \\\\\n'
               '& G M=\\sqrt[n]{a_{1} a_{2} \\cdots a_{n}} \\quad \\text { and } \\quad H '
               'M=\\frac{n}{\\frac{1}{a_{1}}+\\frac{1}{a_{2}}+\\cdots+\\frac{1}{a_{n}}}\n'
               '\\end{aligned}\n'
               '$$\n'
               'are called the quadratic, arithmetic, geometric and harmonic mean for the numbers $a_{1}, a_{2}, \\ldots, a_{n}$, '
               'respectively, and we have\n'
               '$$\n'
               'Q M \\geq A M \\geq G M \\geq H M\n'
               '$$\n'
               '\n'
               'Equalities occur if and only if $a_{1}=a_{2}=\\cdots=a_{n}$.'},
 {'id': 'Theorem 36',
  'category': 'Rearrangement Inequality',
  'names': ['rearrangement inequality'],
  'statement': 'Let $a_{1} \\leq a_{2} \\leq \\cdots \\leq a_{n}$ and $b_{1} \\leq$ $b_{2} \\leq \\cdots \\leq b_{n}$ be real numbers. For '
               'any permutation $\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)$ of $\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ we have the '
               'following inequalities:\n'
               '$$\n'
               '\\begin{aligned}\n'
               'a_{1} b_{1}+a_{2} b_{2}+\\cdots+a_{n} b_{n} & \\geq x_{1} b_{1}+x_{2} b_{2}+\\cdots+x_{n} b_{n} \\\\\n'
               '& \\geq a_{n} b_{1}+a_{n-1} b_{2}+\\cdots+a_{1} b_{n}\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 37',
  'category': 'Rearrangement Inequality',
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ be real numbers and let $\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)$ be a permutation '
               'of $\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$. Then\n'
               '$$\n'
               'a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2} \\geq a_{1} x_{1}+a_{2} x_{2}+\\cdots+a_{n} x_{n}\n'
               '$$'},
 {'id': 'Theorem 40',
  'category': "Convexity, Jensen's Inequality",
  'names': ["jensen's inequality"],
  'statement': 'Let $f:(a, b) \\rightarrow \\mathbb{R}$ be a convex function on the interval $(a, b)$. Let $n \\in \\mathbb{N}$ and '
               '$\\alpha_{1}, \\alpha_{2}, \\ldots, \\alpha_{n} \\in(0,1)$ be real numbers such that '
               '$\\alpha_{1}+\\alpha_{2}+\\cdots+\\alpha_{n}=1$. Then for any $x_{1}, x_{2}, \\ldots, x_{n} \\in(a, b)$ we have\n'
               '$$\n'
               'f\\left(\\sum_{i=1}^{n} \\alpha_{i} x_{i}\\right) \\leq \\sum_{i=1}^{n} \\alpha_{i} f\\left(x_{i}\\right)\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\begin{equation*}\n'
               'f\\left(\\alpha_{1} x_{1}+\\alpha_{2} x_{2}+\\cdots+\\alpha_{n} x_{n}\\right) \\leq \\alpha_{1} '
               'f\\left(x_{1}\\right)+\\alpha_{2} f\\left(x_{2}\\right)+\\cdots+\\alpha_{n} f\\left(x_{n}\\right) \\tag{7.2}\n'
               '\\end{equation*}\n'
               '$$'},
 {'id': 'Theorem 43',
  'category': 'Inequality Between Means',
  'names': ['weighted $a m-g m$ inequality'],
  'statement': 'Let $a_{i} \\in(0, \\infty), i=1,2, \\ldots, n$, and $\\alpha_{i} \\in[0,1], i=1,2, \\ldots, n$, be such that '
               '$\\alpha_{1}+\\alpha_{2}+\\cdots+\\alpha_{n}=1$.\n'
               'Then\n'
               '$$\n'
               '\\begin{equation*}\n'
               'a_{1}^{\\alpha_{1}} a_{2}^{\\alpha_{2}} \\cdots a_{n}^{\\alpha_{n}} \\leq a_{1} \\alpha_{1}+a_{2} '
               '\\alpha_{2}+\\cdots+a_{n} \\alpha_{n} \\tag{7.9}\n'
               '\\end{equation*}\n'
               '$$'},
 {'id': 'Theorem 45',
  'category': 'Trigonometry',
  'names': [],
  'statement': 'Let $\\alpha, \\beta, \\gamma \\in(0, \\pi)$. Then $\\alpha, \\beta$ and $\\gamma$ are the angles of a triangle if and '
               'only if\n'
               '$$\n'
               '\\sin ^{2} \\frac{\\alpha}{2}+\\sin ^{2} \\frac{\\beta}{2}+\\sin ^{2} \\frac{\\gamma}{2}+2 \\sin \\frac{\\alpha}{2} \\cdot '
               '\\sin \\frac{\\beta}{2} \\cdot \\sin \\frac{\\gamma}{2}=1\n'
               '$$'},
 {'id': 'Theorem 48',
  'category': "Hölder's Inequality",
  'names': ["hölder's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be positive real numbers and $p, q>1$ be such that $1 / '
               'p+1 / q=1$.\n'
               'Then\n'
               '$$\n'
               '\\sum_{i=1}^{n} a_{i} b_{i} \\leq\\left(\\sum_{i=1}^{n} a_{i}^{p}\\right)^{\\frac{1}{p}}\\left(\\sum_{i=1}^{n} '
               'b_{i}^{q}\\right)^{\\frac{1}{q}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if '
               '$\\frac{a_{1}^{p}}{b_{1}^{q}}=\\frac{a_{2}^{p}}{b_{2}^{q}}=\\cdots=\\frac{a_{n}^{p}}{b_{n}^{q}}$.'},
 {'id': 'Theorem 54',
  'category': "Minkowski's Inequality",
  'names': ["weighted minkowski's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}$, $\\ldots, b_{n} ; m_{1}, m_{2}, \\ldots, m_{n}$ be three sequences of '
               'positive real numbers and let $p>1$. Then\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{p} m_{i}\\right)^{\\frac{1}{p}} \\leq\\left(\\sum_{i=1}^{n} a_{i}^{p} '
               'm_{i}\\right)^{\\frac{1}{p}}+\\left(\\sum_{i=1}^{n} b_{i}^{p} m_{i}\\right)^{\\frac{1}{p}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 59',
  'category': 'Inequality Between Means',
  'names': ['weighted power mean inequality'],
  'statement': 'Let $a=\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ be a sequence of positive real numbers, and let $m=\\left(m_{1}, '
               'm_{2}, \\ldots, m_{n}\\right)$ also be a sequence of positive real numbers such that $m_{1}+m_{2}+\\cdots+m_{n}=1$.\n'
               'Then for each $r \\leq s$ we have\n'
               '$$\n'
               'M_{r}^{m}(a) \\leq M_{s}^{m}(a)\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\left(m_{1} a_{1}^{r}+m_{2} a_{2}^{r}+\\cdots+m_{n} a_{n}^{r}\\right)^{\\frac{1}{r}} \\leq\\left(m_{1} a_{1}^{s}+m_{2} '
               'a_{2}^{s}+\\cdots+m_{n} a_{n}^{s}\\right)^{\\frac{1}{s}}\n'
               '$$'},
 {'id': 'Theorem 61',
  'category': "Maclaurin's Inequality",
  'names': ["maclaurin's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}>0$. Then\n'
               '$$\n'
               'p_{1} \\geq p_{2}^{\\frac{1}{2}} \\geq \\cdots \\geq p_{k}^{\\frac{1}{k}} \\geq \\cdots \\geq p_{n}^{\\frac{1}{n}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $a_{1}=a_{2}=\\cdots=a_{n}$.'},
 {'id': 'Theorem 62',
  'category': "Schur's Inequality",
  'names': ["schur's inequality"],
  'statement': 'Let $\\alpha \\in \\mathbb{R}$ and $\\beta>0$. Then we have\n'
               '$$\n'
               'T[\\alpha+2 \\beta, 0,0]+T[\\alpha, \\beta, \\beta] \\geq 2 T[\\alpha+\\beta, \\beta, 0]\n'
               '$$'},
 {'id': 'Theorem 66',
  'category': "Muirhead's Inequality",
  'names': ["muirhead's theorem"],
  'statement': 'Let $x_{1}, x_{2}, \\ldots, x_{n}$ be a sequence of non-negative real numbers and let $\\left(\\alpha_{i}\\right)$ and '
               '$\\left(\\beta_{i}\\right)$ be sequences of positive real numbers such that $\\left(\\beta_{i}\\right) '
               '\\prec\\left(\\alpha_{i}\\right)$. Then\n'
               '$$\n'
               'T\\left[\\beta_{i}\\right] \\leq T\\left[\\alpha_{i}\\right]\n'
               '$$\n'
               '\n'
               'Equality occurs iff $\\left(\\alpha_{i}\\right)=\\left(\\beta_{i}\\right)$ or $x_{1}=x_{2}=\\cdots=x_{n}$.'},
 {'id': 'Theorem 68',
  'category': "Karamata's Inequality",
  'names': ["karamata's inequality"],
  'statement': 'Let $f: I \\rightarrow \\mathbb{R}$ be a convex function on the interval $I \\subseteq \\mathbb{R}$ and let '
               '$\\left(a_{i}\\right)_{i=1}^{n},\\left(b_{i}\\right)_{i=1}^{n}$, where $a_{i}, b_{i} \\in I, i=$ $1,2, \\ldots, n$, are '
               'two sequences, such that $\\left(a_{i}\\right) \\succ\\left(b_{i}\\right)$. Then\n'
               '$$\n'
               'f\\left(a_{1}\\right)+f\\left(a_{2}\\right)+\\cdots+f\\left(a_{n}\\right) \\geq '
               'f\\left(b_{1}\\right)+f\\left(b_{2}\\right)+\\cdots+f\\left(b_{n}\\right)\n'
               '$$'},
 {'id': 'Theorem 70',
  'category': 'Theorems from Differential Calculus',
  'names': [],
  'statement': 'Let $f:[a, b] \\rightarrow \\mathbb{R}$ and $g:[a, b] \\rightarrow \\mathbb{R}$ be functions such that:\n'
               '(i) $f$ and $g$ are continuous on $[a, b]$ and $f(a)=g(a)$;\n'
               '(ii) $f$ and $g$ are differentiable on $(a, b)$;\n'
               '(iii) $f^{\\prime}(x)>g^{\\prime}(x)$, for all $x \\in(a, b)$.\n'
               '\n'
               'Then, for all $x \\in(a, b)$, we have $f(x)>g(x)$.'},
 {'id': 'Theorem 72',
  'category': 'Miscellaneous',
  'names': [],
  'statement': 'Let $x, y, z \\geq 0$, and $p=x+y+z, q=x y+y z+z x, r=x y z$.\n'
               'Then we have the following inequalities:\n'
               '$$\n'
               '\\begin{array}{ll}\n'
               'N_{3}: p q-9 r \\geq 0, & N_{9}: p^{4}+3 q^{2} \\geq 4 p^{2} q \\\\\n'
               'N_{4}: p^{2} \\geq 3 q, & N_{10}: 2 p^{3}+9 r^{2} \\geq 7 p q r \\\\\n'
               'N_{5}: p^{3} \\geq 27 r, & N_{11}: p^{2} q+3 p r \\geq 4 q^{2} \\\\\n'
               'N_{6}: q^{3} \\geq 27 r^{2}, & N_{12}: q^{3}+9 r^{2} \\geq 4 p q r \\\\\n'
               'N_{7}: q^{2} \\geq 3 p r, & N_{13}: p q^{2} \\geq 2 p^{2} r+3 q r \\\\\n'
               'N_{8}: 2 p^{3}+9 r \\geq 7 p q, &\n'
               '\\end{array}\n'
               '$$'},
 {'id': 'Theorem 77',
  'category': 'Abstract Concreteness Method',
  'names': [],
  'statement': "If the function $f(a b c, a b+b c+c a, a+b+c)$ is a concave function then it achieves it's maximum and minimum values on "
               '$\\mathbb{R}$ when $(a-b)(b-c)(c-a)=0$, and on $\\mathbb{R}^{+}$when $(a-b)(b-c)(c-a)=0$ or $a b c=0$.'},
 {'id': 'Theorem 79',
  'category': 'SMV Theorem',
  'names': ['smv theorem'],
  'statement': 'Let $F: I \\subset \\mathbb{R}^{n} \\rightarrow \\mathbb{R}$ be a symmetric, continuous, function satisfying '
               '$F\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right) \\geq F\\left(b_{1}, b_{2}, \\ldots, b_{n}\\right)$, where the sequence '
               '$\\left(b_{1}, b_{2}, \\ldots, b_{n}\\right)$ is a sequence obtained from the sequence $\\left(a_{1}, a_{2}, \\ldots, '
               'a_{n}\\right)$ by some predefined transformation ( $a \\Delta$-transformation).\n'
               'Then we have $F\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right) \\geq F(x, x, \\ldots, x)$, with '
               '$x=\\frac{x_{1}+x_{2}+\\cdots+x_{n}}{n}$.'},
 {'id': 'Theorem 81',
  'category': "Heron's Theorem",
  'names': ["heron's formula"],
  'statement': 'Let $a, b, c$ be the sides of a triangle. Then the area of the triangle is given by $A=\\sqrt{s(s-a)(s-b)(s-c)}$, where '
               '$s=\\frac{a+b+c}{2}$ is the semiperimeter of the triangle.'}]
