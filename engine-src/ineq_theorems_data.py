"""Named inequality theorems from IneqMath (https://huggingface.co/datasets/AI4Math/IneqMath,
json/theorems.json), data licence CC BY-SA 4.0 (Pan Lu et al., "Solving Inequality Proofs with Large Language Models",
NeurIPS 2025). This file is a copy of that data and stays under CC BY-SA 4.0. All 83 of the 83 theorems.
"""
THEOREMS = [{'id': 'Theorem 1',
  'category': "Abel's Summation Formula",
  'names': ["abel's summation formula", 'abel'],
  'statement': 'If $a_{1}, a_{2}, \\ldots, a_{n}, b_{1}, b_{2}, \\ldots, b_{n}$ are real or complex numbers, and\n'
               '\n'
               '$$\n'
               'S_{i}=a_{1}+a_{2}+\\ldots+a_{i}, i=1,2, \\ldots, n\n'
               '$$\n'
               '\n'
               'then\n'
               '\n'
               '$$\n'
               '\\sum_{i=1}^{n} a_{i} b_{i}=\\sum_{i=1}^{n-1} S_{i}\\left(b_{i}-b_{i+1}\\right)+S_{n} b_{n}\n'
               '$$'},
 {'id': 'Theorem 2',
  'category': 'Inequality Between Means',
  'names': ['am-gm (arithmetic mean-geometric mean) inequality', 'am-gm'],
  'statement': 'If $a_{1}, a_{2}, \\ldots, a_{n}$ are nonnegative real numbers, then\n'
               '\n'
               '$$\n'
               '\\frac{1}{n} \\sum_{i=1}^{n} a_{i} \\geq\\left(a_{1} a_{2} \\ldots a_{n}\\right)^{\\frac{1}{n}}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{1}=a_{2}=\\ldots=a_{n}$. This inequality is a special case of the Power Mean '
               'Inequality.'},
 {'id': 'Theorem 3',
  'category': 'Inequality Between Means',
  'names': ['arithmetic mean-harmonic mean (am-hm) inequality', 'am-hm'],
  'statement': 'If $a_{1}, a_{2}, \\ldots, a_{n}$ are positive real numbers, then\n'
               '\n'
               '$$\n'
               '\\frac{1}{n} \\sum_{i=1}^{n} a_{i} \\geq \\frac{1}{\\frac{1}{n} \\sum_{i=1}^{n} \\frac{1}{a_{i}}}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{1}=a_{2}=\\ldots=a_{n}$. This inequality is a special case of the Power Mean '
               'Inequality.'},
 {'id': 'Theorem 4',
  'category': "Bernoulli's Inequality",
  'names': ["bernoulli's inequality", 'bernoulli'],
  'statement': 'For any real numbers $x>-1$ and $a>1$ we have $(1+x)^{a} \\geq 1+a x$.'},
 {'id': 'Theorem 5',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ["cauchy-schwarz's inequality", 'cauchy-schwarz'],
  'statement': 'For any real numbers $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}, \\ldots, b_{n}$\n'
               '\n'
               '$$\n'
               '\\begin{gathered}\n'
               '\\left(a_{1}^{2}+a_{2}^{2}+\\ldots+a_{n}^{2}\\right)\\left(b_{1}^{2}+b_{2}^{2}+\\ldots+b_{n}^{2}\\right) \\geq '
               '\\\\\n'
               '\\geq\\left(a_{1} b_{1}+a_{2} b_{2}+\\ldots+a_{n} b_{n}\\right)^{2}\n'
               '\\end{gathered}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{i}$ and $b_{i}$ are proportional, $i=1,2, \\ldots, n$.'},
 {'id': 'Theorem 6',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ["cauchy-schwarz's inequality for integrals"],
  'statement': 'If $a, b$ are real numbers, $a<b$, and $f, g:[a, b] \\rightarrow R$ are integrable functions, then\n'
               '\n'
               '$$\n'
               '\\left(\\int_{a}^{b} f(x) g(x) d x\\right)^{2} \\leq\\left(\\int_{a}^{b} f^{2}(x) d x\\right) '
               '\\cdot\\left(\\int_{a}^{b} g^{2}(x) d x\\right)\n'
               '$$'},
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
 {'id': 'Theorem 9',
  'category': "Convexity, Jensen's Inequality",
  'names': ['convex function'],
  'statement': 'A real-valued function $f$ defined on an interval $I$ of real numbers is convex if, for any $x, y$ in $I$ and '
               'any nonnegative numbers $\\alpha, \\beta$ with sum 1 ,\n'
               '\n'
               '$$\n'
               'f(\\alpha x+\\beta y) \\leq \\alpha f(x)+\\beta f(y)\n'
               '$$'},
 {'id': 'Theorem 10',
  'category': "Convexity, Jensen's Inequality",
  'names': ['convexity'],
  'statement': 'A function $f(x)$ is concave up (down) on $[a, b] \\subseteq \\mathbb{R}$ if $f(x)$ lies under (over) the line '
               'connecting $\\left(a_{1}, f\\left(a_{1}\\right)\\right)$ and $\\left(b_{1}, f\\left(b_{1}\\right)\\right)$ for '
               'all\n'
               '\n'
               '$$\n'
               'a \\leq a_{1}<x<b_{1} \\leq b\n'
               '$$\n'
               '\n'
               'A function $g(x)$ is concave up (down) on the Euclidean plane if it is concave up (down) on each line in the '
               'plane, where we identify the line naturally\n'
               'with $\\mathbb{R}$.\n'
               'Concave up and down functions are also called convex and concave, respectively.\n'
               'If $f$ is concave up on an interval $[a, b]$ and $\\lambda_{1}, \\lambda_{2}, \\ldots, \\lambda_{n}$ are '
               'nonnegative numbers wit sum equal to 1 , then\n'
               '$\\lambda_{1} f\\left(x_{1}\\right)+\\lambda_{2} f\\left(x_{2}\\right)+\\ldots+\\lambda_{n} '
               'f\\left(x_{n}\\right) \\geq f\\left(\\lambda_{1} x_{1}+\\lambda_{2} x_{2}+\\ldots+\\lambda_{n} x_{n}\\right)$\n'
               'for any $x_{1}, x_{2}, \\ldots, x_{n}$ in the interval $[a, b]$. If the function is concave down, the inequality '
               "is reversed. This is Jensen's Inequality."},
 {'id': 'Theorem 11',
  'category': 'Cyclic Sum',
  'names': ['cyclic sum'],
  'statement': 'Let $n$ be a positive integer. Given a function $f$ of $n$ variables, define the cyclic sum of variables '
               '$\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)$ as\n'
               '\n'
               '$$\n'
               '\\begin{gathered}\n'
               '\\sum_{c y c} f\\left(x_{1}, x_{3}, \\ldots, x_{n}\\right)=f\\left(x_{1}, x_{2}, \\ldots, '
               'x_{n}\\right)+f\\left(x_{2}, x_{3}, \\ldots, x_{n}, x_{1}\\right) \\\\\n'
               '+\\ldots+f\\left(a_{n}, a_{1}, a_{2}, \\ldots, a_{n-1}\\right)\n'
               '\\end{gathered}\n'
               '$$'},
 {'id': 'Theorem 12',
  'category': "Hölder's Inequality",
  'names': ["hölder's inequality", 'hölder'],
  'statement': 'If $r, s$ are positive real numbers such that $\\frac{1}{r}+\\frac{1}{s}=1$, then for any positive real numbers '
               '$a_{1}, a_{2}, \\ldots, a_{n}$,\n'
               '$b_{1}, b_{2}, \\ldots, b_{n}$\n'
               '\n'
               '$$\n'
               '\\frac{\\sum_{i=1}^{n} a_{i} b_{i}}{n} \\leq\\left(\\frac{\\sum_{i=1}^{n} a_{i}^{r}}{n}\\right)^{\\frac{1}{r}} '
               '\\cdot\\left(\\frac{\\sum_{i=1}^{n} b_{i}^{s}}{n}\\right)^{\\frac{1}{s}}\n'
               '$$'},
 {'id': 'Theorem 13',
  'category': 'Huygens Inequality',
  'names': ['huygens inequality'],
  'statement': 'If $p_{1}, p_{2}, \\ldots, p_{n}, a_{1}, a_{2}, \\ldots, a_{n}, b_{1}, b_{2}, \\ldots, b_{n}$ are positive real '
               'numbers with $p_{1}+p_{2}+\\ldots+p_{n}=1$, then\n'
               '\n'
               '$$\n'
               '\\prod_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{p_{i}} \\geq \\prod_{i=1}^{n} a_{i}^{p_{i}}+\\prod_{i=1}^{n} '
               'b_{i}^{p_{i}}\n'
               '$$'},
 {'id': 'Theorem 14',
  'category': "Maclaurin's Inequality",
  'names': ["mac laurin's inequality", 'mac laurin'],
  'statement': 'For any positive real numbers $x_{1}, x_{2}, \\ldots, x_{n}$\n'
               '\n'
               '$$\n'
               'S_{1} \\geq S_{2} \\geq \\ldots \\geq S_{n}\n'
               '$$\n'
               '\n'
               'where\n'
               '\n'
               '$$\n'
               'S_{k}=\\sqrt[k]{\\frac{\\sum_{1 \\leq i_{1}<i_{2}<\\ldots<i_{k} \\leq n} x_{i_{1}} \\cdot x_{i_{2}} \\cdot '
               '\\ldots \\cdot x_{i_{k}}}{\\binom{n}{k}}}\n'
               '$$'},
 {'id': 'Theorem 15',
  'category': "Minkowski's Inequality",
  'names': ["minkowski's inequality", 'minkowski'],
  'statement': 'For any real number $r \\geq 1$ and any positive real numbers $a_{1}, a_{2}, \\ldots, a_{n}, b_{1}, b_{2}, '
               '\\ldots, b_{n}$\n'
               '\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{r}\\right)^{\\frac{1}{r}} \\leq\\left(\\sum_{i=1}^{n} '
               'a_{i}^{r}\\right)^{\\frac{1}{r}}+\\left(\\sum_{i=1}^{n} b_{i}^{r}\\right)^{\\frac{1}{r}}\n'
               '$$'},
 {'id': 'Theorem 16',
  'category': 'Inequality Between Means',
  'names': ['power mean inequality'],
  'statement': 'For any positive real numbers $a_{1}, a_{2}, \\ldots, a_{n}$ with sum equal to 1 , and any positive real numbers '
               '$x_{1}, x_{2}, \\ldots, x_{n}$, we define $M_{r}=\\left(a_{1} x_{1}^{r}+a_{2} x_{2}^{r}+\\right.$ '
               '$\\left.\\ldots+a_{n} x_{n}^{r}\\right)^{\\frac{1}{r}}$ if $r$ is a non-zero real and $M_{0}=x_{1}^{a_{1}} '
               'x_{2}^{a_{2}} \\ldots x_{n}^{a_{n}}, M_{\\infty}=$ $\\max \\left\\{x_{1}, x_{2}, \\ldots, x_{n}\\right\\}, '
               'M_{-\\infty}=\\min \\left\\{x_{1}, x_{2}, \\ldots, x_{n}\\right\\}$. Then for any reals $s \\leq t$ we have '
               '$M_{-\\infty} \\leq M_{s} \\leq M_{t} \\leq M_{\\infty}$.'},
 {'id': 'Theorem 17',
  'category': 'Inequality Between Means',
  'names': ['root mean square inequality'],
  'statement': 'If $a_{1}, a_{2}, \\ldots, a_{n}$ are nonnegative real numbers, then\n'
               '\n'
               '$$\n'
               '\\sqrt{\\frac{a_{1}^{2}+a_{2}^{2}+\\ldots+a_{n}^{2}}{n}} \\geq \\frac{a_{1}+a_{2}+\\ldots+a_{n}}{n}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{1}=a_{2}=\\ldots=a_{n}$.'},
 {'id': 'Theorem 18',
  'category': "Schur's Inequality",
  'names': ["schur's inequality", 'schur'],
  'statement': 'For any positive real numbers $x, y, z$ and any $r>0, x^{r}(x-y)(x-z)+y^{r}(y-$ $z)(y-x)+z^{r}(z-x)(z-y) \\geq '
               '0$. The most common case is $r=1$, which has the following equivalent forms:\n'
               '\n'
               '1) $\\quad x^{3}+y^{3}+z^{3}+3 x y z \\geq x y(x+y)+y z(y+z)+z x(z+x)$;\n'
               '2) $\\quad x y z \\geq(x+y-z)(y+z-z)(z+x-y)$;\n'
               '3) if $x+y+z=1$ then $x y+y z+z x \\leq \\frac{1+9 x y z}{4}$.'},
 {'id': 'Theorem 19',
  'category': "Suranyi's Inequality",
  'names': ["suranyi's inequality", 'suranyi'],
  'statement': 'For any nonnegative real numbers $a_{1}, a_{2}, \\ldots, a_{n}$\n'
               '\n'
               '$$\n'
               '(n-1) \\sum_{k=1}^{n} a_{k}^{n}+n \\prod_{k=1}^{n} a_{k} \\geq\\left(\\sum_{k=1}^{n} a_{k}\\right) '
               '\\cdot\\left(\\sum_{k=1}^{n} a_{k}^{n-1}\\right)\n'
               '$$'},
 {'id': 'Theorem 20',
  'category': "Turkevici's Inequality",
  'names': ["turkevici's inequality", 'turkevici'],
  'statement': 'For any positive real numbers $x, y, z, t$,\n'
               '\n'
               '$$\n'
               'x^{4}+y^{4}+z^{4}+t^{4}+2 x y z t \\geq x^{2} y^{2}+y^{2} z^{2}+z^{2} t^{2}+t^{2} x^{2}+x^{2} z^{2}+y^{2} t^{2}\n'
               '$$'},
 {'id': 'Theorem 21',
  'category': 'Inequality Between Means',
  'names': ['weighted am-gm inequality'],
  'statement': 'For any nonnegative real numbers $a_{1}, a_{2}, \\ldots, a_{n}$, if $w_{1}, w_{2}, \\ldots, w_{n}$ are '
               'nonnegative real numbers (weights) with sum 1 , then\n'
               '\n'
               '$$\n'
               'w_{1} a_{1}+w_{2} a_{2}+\\ldots+w_{n} a_{n} \\geq a_{1}^{w_{1}} a_{2}^{w_{2}} \\ldots a_{n}^{w_{n}}\n'
               '$$\n'
               '\n'
               'with equality if and only if $a_{1}=a_{2}=\\ldots=a_{n}$.'},
 {'id': 'Theorem 22',
  'category': 'Inequality Between Means',
  'names': [],
  'statement': 'Let $a, b \\in \\mathbb{R}^{+}$, and let us denote\n'
               '$$\n'
               'Q M=\\sqrt{\\frac{a^{2}+b^{2}}{2}}, \\quad A M=\\frac{a+b}{2}, \\quad G M=\\sqrt{a b} \\quad \\text { and } '
               '\\quad H M=\\frac{2}{\\frac{1}{a}+\\frac{1}{b}}\n'
               '$$\n'
               '\n'
               'Then\n'
               '$$\n'
               '\\begin{equation*}\n'
               'Q M \\geq A M \\geq G M \\geq H M \\tag{2.1}\n'
               '\\end{equation*}\n'
               '$$\n'
               '\n'
               'Equalities occur if and only if $a=b$.'},
 {'id': 'Theorem 23',
  'category': 'Inequality Between Means',
  'names': [],
  'statement': 'Let $a, b, c \\in \\mathbb{R}^{+}$, and let us denote\n'
               '$$\n'
               '\\begin{aligned}\n'
               'Q M & =\\sqrt{\\frac{a^{2}+b^{2}+c^{2}}{3}}, \\quad A M=\\frac{a+b+c}{3}, \\quad G M=\\sqrt[3]{a b c} \\text { '
               'and } \\\\\n'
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
 {'id': 'Theorem 24',
  'category': "Bernoulli's Inequality",
  'names': ["bernoulli's inequality"],
  'statement': 'Let $x_{i}, i=1,2, \\ldots, n$, be real numbers with the same sign, greater then -1 . Then we have\n'
               '$$\n'
               '\\begin{equation*}\n'
               '\\left(1+x_{1}\\right)\\left(1+x_{2}\\right) \\cdots\\left(1+x_{n}\\right) \\geq 1+x_{1}+x_{2}+\\cdots+x_{n} '
               '\\tag{4.1}\n'
               '\\end{equation*}\n'
               '$$'},
 {'id': 'Theorem 25',
  'category': "Bernoulli's Inequality",
  'names': ["bernoulli's inequality"],
  'statement': 'Let $n \\in \\mathbb{N}$ and $x>-1$. Then $(1+x)^{n} \\geq 1+n x$'},
 {'id': 'Theorem 26',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ['cauchy-schwarz inequality'],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}$, $\\ldots, b_{n}$ be real numbers. Then we have\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n} a_{i}^{2}\\right)\\left(\\sum_{i=1}^{n} b_{i}^{2}\\right) \\geq\\left(\\sum_{i=1}^{n} '
               'a_{i} b_{i}\\right)^{2}\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\left(a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2}\\right)\\left(b_{1}^{2}+b_{2}^{2}+\\cdots+b_{n}^{2}\\right) '
               '\\geq\\left(a_{1} b_{1}+a_{2} b_{2}+\\cdots+a_{n} b_{n}\\right)^{2}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if the sequences $\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ and $\\left(b_{1}, '
               'b_{2}\\right.$, $\\ldots, b_{n}$ ) are proportional, i.e. '
               '$\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 27',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a, b, x, y$ be real numbers and $x, y>0$. Then we have\n'
               '$$\n'
               '\\text { (1) } \\frac{a^{2}}{x}+\\frac{b^{2}}{y} \\geq \\frac{(a+b)^{2}}{x+y}, \\quad \\text { (2) } '
               '\\frac{a^{2}}{x}+\\frac{b^{2}}{y}+\\frac{c^{2}}{z} \\geq \\frac{(a+b+c)^{2}}{x+y+z} \\text {. }\n'
               '$$'},
 {'id': 'Theorem 28',
  'category': "Chebishev's Inequality",
  'names': ["chebishev's inequality"],
  'statement': 'Let $a_{1} \\leq a_{2} \\leq \\cdots \\leq a_{n}$ and $b_{1} \\leq b_{2} \\leq$ $\\cdots \\leq b_{n}$ be real '
               'numbers. Then we have\n'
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
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be real numbers such that $b_{1}, b_{2}, '
               '\\ldots, b_{n}>0$. Then\n'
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
               '& \\quad '
               '\\geq\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)\\left(a_{1}^{n-1}+a_{2}^{n-1}+\\cdots+a_{n}^{n-1}\\right)\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 31',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be real numbers. Then\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& \\sqrt{a_{1}^{2}+b_{1}^{2}}+\\sqrt{a_{2}^{2}+b_{2}^{2}}+\\cdots+\\sqrt{a_{n}^{2}+b_{n}^{2}} \\\\\n'
               '& \\quad \\geq '
               '\\sqrt{\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)^{2}+\\left(b_{1}+b_{2}+\\cdots+b_{n}\\right)^{2}}\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 32',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a, b, c$ and $x, y, z$ be positive real numbers. Then\n'
               '$$\n'
               '\\frac{x}{y+z}(b+c)+\\frac{y}{z+x}(c+a)+\\frac{z}{x+y}(a+b) \\geq \\sqrt{3(a b+b c+c a)}\n'
               '$$'},
 {'id': 'Theorem 33',
  'category': "Chebishev's Inequality",
  'names': [],
  'statement': 'Let $x>-1$ and $r \\geq 1, r \\in \\mathbb{Q}$. Then\n$$\n(1+x)^{r} \\geq 1+r x\n$$'},
 {'id': 'Theorem 34',
  'category': "Chebishev's Inequality",
  'names': [],
  'statement': 'Let $x>-1$ and $\\alpha \\in[1, \\infty), \\alpha \\in \\mathbb{R}$. Then\n'
               '$$\n'
               '(1+x)^{\\alpha} \\geq 1+\\alpha x\n'
               '$$'},
 {'id': 'Theorem 35',
  'category': 'Inequality Between Means',
  'names': ['mean inequalities'],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ be positive real numbers. The numbers\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& Q M=\\sqrt{\\frac{a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2}}{n}}, \\quad A M=\\frac{a_{1}+a_{2}+\\cdots+a_{n}}{n} '
               '\\\\\n'
               '& G M=\\sqrt[n]{a_{1} a_{2} \\cdots a_{n}} \\quad \\text { and } \\quad H '
               'M=\\frac{n}{\\frac{1}{a_{1}}+\\frac{1}{a_{2}}+\\cdots+\\frac{1}{a_{n}}}\n'
               '\\end{aligned}\n'
               '$$\n'
               'are called the quadratic, arithmetic, geometric and harmonic mean for the numbers $a_{1}, a_{2}, \\ldots, '
               'a_{n}$, respectively, and we have\n'
               '$$\n'
               'Q M \\geq A M \\geq G M \\geq H M\n'
               '$$\n'
               '\n'
               'Equalities occur if and only if $a_{1}=a_{2}=\\cdots=a_{n}$.'},
 {'id': 'Theorem 36',
  'category': 'Rearrangement Inequality',
  'names': ['rearrangement inequality'],
  'statement': 'Let $a_{1} \\leq a_{2} \\leq \\cdots \\leq a_{n}$ and $b_{1} \\leq$ $b_{2} \\leq \\cdots \\leq b_{n}$ be real '
               'numbers. For any permutation $\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)$ of $\\left(a_{1}, a_{2}, \\ldots, '
               'a_{n}\\right)$ we have the following inequalities:\n'
               '$$\n'
               '\\begin{aligned}\n'
               'a_{1} b_{1}+a_{2} b_{2}+\\cdots+a_{n} b_{n} & \\geq x_{1} b_{1}+x_{2} b_{2}+\\cdots+x_{n} b_{n} \\\\\n'
               '& \\geq a_{n} b_{1}+a_{n-1} b_{2}+\\cdots+a_{1} b_{n}\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 37',
  'category': 'Rearrangement Inequality',
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ be real numbers and let $\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right)$ be a '
               'permutation of $\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$. Then\n'
               '$$\n'
               'a_{1}^{2}+a_{2}^{2}+\\cdots+a_{n}^{2} \\geq a_{1} x_{1}+a_{2} x_{2}+\\cdots+a_{n} x_{n}\n'
               '$$'},
 {'id': 'Theorem 38',
  'category': "Convexity, Jensen's Inequality",
  'names': [],
  'statement': 'Let $f:(a, b) \\rightarrow \\mathbb{R}$ and for any $x \\in(a, b)$ suppose there exists a second derivative '
               '$f^{\\prime \\prime}(x)$. The function $f(x)$ is convex on $(a, b)$ if and only if for each $x \\in(a, b)$ we '
               'have $f^{\\prime \\prime}(x) \\geq 0$. If $f^{\\prime \\prime}(x)>0$ for each $x \\in(a, b)$, then $f$ is '
               'strictly convex on $(a, b)$.'},
 {'id': 'Theorem 39',
  'category': "Convexity, Jensen's Inequality",
  'names': [],
  'statement': 'Let $f_{1}, f_{2}, \\ldots, f_{n}$ be convex functions on $(a, b)$. Then the function $c_{1} f_{1}+c_{2} '
               'f_{2}+\\cdots+c_{n} f_{n}$ is also convex on $(a, b)$, for any $c_{1}, c_{2}, \\ldots, c_{n} \\in$ $(0, '
               '\\infty)$'},
 {'id': 'Theorem 40',
  'category': "Convexity, Jensen's Inequality",
  'names': ["jensen's inequality"],
  'statement': 'Let $f:(a, b) \\rightarrow \\mathbb{R}$ be a convex function on the interval $(a, b)$. Let $n \\in \\mathbb{N}$ '
               'and $\\alpha_{1}, \\alpha_{2}, \\ldots, \\alpha_{n} \\in(0,1)$ be real numbers such that '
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
 {'id': 'Theorem 41',
  'category': "Popoviciu's Inequality",
  'names': ["popoviciu's inequality"],
  'statement': 'Let $f:[a, b] \\rightarrow \\mathbb{R}$ be a convex function on the interval $[a, b]$. Then for any $x, y, z '
               '\\in[a, b]$ we have\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& f\\left(\\frac{x+y+z}{3}\\right)+\\frac{f(x)+f(y)+f(z)}{3} \\\\\n'
               '& \\quad \\geq '
               '\\frac{2}{3}\\left(f\\left(\\frac{x+y}{2}\\right)+f\\left(\\frac{y+z}{2}\\right)+f\\left(\\frac{z+x}{2}\\right)\\right)\n'
               '\\end{aligned}\n'
               '$$'},
 {'id': 'Theorem 42',
  'category': "Popoviciu's Inequality",
  'names': ["generalized popoviciu's inequality"],
  'statement': 'Let $f:[a, b] \\rightarrow \\mathbb{R}$ be $a$ convex function on the interval $[a, b]$ and $a_{1}, a_{2}, '
               '\\ldots, a_{n} \\in[a, b]$. Then\n'
               '$$\n'
               '\\begin{aligned}\n'
               '& f\\left(a_{1}\\right)+f\\left(a_{2}\\right)+\\cdots+f\\left(a_{n}\\right)+n(n-2) f(a) \\\\\n'
               '& \\quad \\geq(n-1)\\left(f\\left(b_{1}\\right)+f\\left(b_{2}\\right)+\\cdots+f\\left(b_{n}\\right)\\right)\n'
               '\\end{aligned}\n'
               '$$\n'
               'where $a=\\frac{a_{1}+a_{2}+\\cdots+a_{n}}{n}$, and $b_{i}=\\frac{1}{n-1} \\sum_{i \\neq j} a_{j}$ for all $i$.'},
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
 {'id': 'Theorem 44',
  'category': 'Trigonometry',
  'names': [],
  'statement': 'Let $\\alpha, \\beta, \\gamma \\in(0, \\pi)$. Then $\\alpha, \\beta$ and $\\gamma$ are the angles of a triangle '
               'if and only if\n'
               '$$\n'
               '\\tan \\frac{\\alpha}{2} \\tan \\frac{\\beta}{2}+\\tan \\frac{\\beta}{2} \\tan \\frac{\\gamma}{2}+\\tan '
               '\\frac{\\alpha}{2} \\tan \\frac{\\gamma}{2}=1\n'
               '$$'},
 {'id': 'Theorem 45',
  'category': 'Trigonometry',
  'names': [],
  'statement': 'Let $\\alpha, \\beta, \\gamma \\in(0, \\pi)$. Then $\\alpha, \\beta$ and $\\gamma$ are the angles of a triangle '
               'if and only if\n'
               '$$\n'
               '\\sin ^{2} \\frac{\\alpha}{2}+\\sin ^{2} \\frac{\\beta}{2}+\\sin ^{2} \\frac{\\gamma}{2}+2 \\sin '
               '\\frac{\\alpha}{2} \\cdot \\sin \\frac{\\beta}{2} \\cdot \\sin \\frac{\\gamma}{2}=1\n'
               '$$'},
 {'id': 'Theorem 46',
  'category': "Young's Inequality",
  'names': ["young's inequality"],
  'statement': 'Let $a, b>0$ and $p, q>1$ be real numbers such that $1 / p+1 / q=1$. Then $a b \\leq '
               '\\frac{a^{p}}{p}+\\frac{b^{q}}{q}$. Equality occurs if and only if $a^{p}=b^{q}$.'},
 {'id': 'Theorem 47',
  'category': "Hölder's Inequality",
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, a_{3} ; b_{1}, b_{2}, b_{3} ; c_{1}, c_{2}, c_{3}$ be positive real numbers.\n'
               'Then we have\n'
               '$$\n'
               '\\left(a_{1}^{3}+a_{2}^{3}+a_{3}^{3}\\right)\\left(b_{1}^{3}+b_{2}^{3}+b_{3}^{3}\\right)\\left(c_{1}^{3}+c_{2}^{3}+c_{3}^{3}\\right) '
               '\\geq\\left(a_{1} b_{1} c_{1}+a_{2} b_{2} c_{2}+a_{3} b_{3} c_{3}\\right)^{3} .\n'
               '$$'},
 {'id': 'Theorem 48',
  'category': "Hölder's Inequality",
  'names': ["hölder's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be positive real numbers and $p, q>1$ be such '
               'that $1 / p+1 / q=1$.\n'
               'Then\n'
               '$$\n'
               '\\sum_{i=1}^{n} a_{i} b_{i} \\leq\\left(\\sum_{i=1}^{n} a_{i}^{p}\\right)^{\\frac{1}{p}}\\left(\\sum_{i=1}^{n} '
               'b_{i}^{q}\\right)^{\\frac{1}{q}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if '
               '$\\frac{a_{1}^{p}}{b_{1}^{q}}=\\frac{a_{2}^{p}}{b_{2}^{q}}=\\cdots=\\frac{a_{n}^{p}}{b_{n}^{q}}$.'},
 {'id': 'Theorem 49',
  'category': "Hölder's Inequality",
  'names': ["weighted hölder's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots$, $b_{n} ; m_{1}, m_{2}, \\ldots, m_{n}$ be three '
               'sequences of positive real numbers and $p, q>1$ be such that $1 / p+1 / q=1$.\n'
               'Then\n'
               '$$\n'
               '\\sum_{i=1}^{n} a_{i} b_{i} m_{i} \\leq\\left(\\sum_{i=1}^{n} a_{i}^{p} '
               'm_{i}\\right)^{\\frac{1}{p}}\\left(\\sum_{i=1}^{n} b_{i}^{q} m_{i}\\right)^{\\frac{1}{q}}\n'
               '$$\n'
               '\n'
               'Equality occurs iff '
               '$\\frac{a_{1}^{p}}{b_{1}^{q}}=\\frac{a_{2}^{p}}{b_{2}^{q}}=\\cdots=\\frac{a_{n}^{p}}{b_{n}^{q}}$.'},
 {'id': 'Theorem 50',
  'category': "Hölder's Inequality",
  'names': ["generalized hölder's inequality"],
  'statement': 'Let $a_{i j}, i=1,2, \\ldots, m ; j=$ $1,2, \\ldots, n$, be positive real numbers, and $\\alpha_{1}, '
               '\\alpha_{2}, \\ldots, \\alpha_{n}$ be positive real numbers such that '
               '$\\alpha_{1}+\\alpha_{2}+\\cdots+\\alpha_{n}=1$.\n'
               'Then\n'
               '$$\n'
               '\\sum_{i=1}^{m}\\left(\\prod_{j=1}^{m} a_{i j}^{\\alpha_{j}}\\right) \\leq '
               '\\prod_{j=1}^{n}\\left(\\sum_{i=1}^{m} a_{i j}\\right)^{\\alpha_{j}}\n'
               '$$'},
 {'id': 'Theorem 51',
  'category': "Minkowski's Inequality",
  'names': ["first minkowski's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be positive real numbers and $p>1$. Then\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{p}\\right)^{\\frac{1}{p}} \\leq\\left(\\sum_{i=1}^{n} '
               'a_{i}^{p}\\right)^{\\frac{1}{p}}+\\left(\\sum_{i=1}^{n} b_{i}^{p}\\right)^{\\frac{1}{p}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 52',
  'category': "Minkowski's Inequality",
  'names': ["second minkowski's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}, \\ldots, b_{n}$ be positive real numbers and $p>1$. Then\n'
               '$$\n'
               '\\left(\\left(\\sum_{i=1}^{n} a_{i}\\right)^{p}+\\left(\\sum_{i=1}^{n} b_{i}\\right)^{p}\\right)^{\\frac{1}{p}} '
               '\\leq \\sum_{i=1}^{n}\\left(a_{i}^{p}+b_{i}^{p}\\right)^{\\frac{1}{p}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 53',
  'category': "Minkowski's Inequality",
  'names': ["third minkowski's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}$, $\\ldots, b_{n}$ be positive real numbers. Then\n'
               '$$\n'
               '\\sqrt[n]{a_{1} a_{2} \\cdots a_{n}}+\\sqrt[n]{b_{1} b_{2} \\cdots b_{n}} \\leq '
               '\\sqrt[n]{\\left(a_{1}+b_{1}\\right)\\left(a_{2}+b_{2}\\right) \\cdots\\left(a_{n}+b_{n}\\right)}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 54',
  'category': "Minkowski's Inequality",
  'names': ["weighted minkowski's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n} ; b_{1}, b_{2}$, $\\ldots, b_{n} ; m_{1}, m_{2}, \\ldots, m_{n}$ be three '
               'sequences of positive real numbers and let $p>1$. Then\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n}\\left(a_{i}+b_{i}\\right)^{p} m_{i}\\right)^{\\frac{1}{p}} \\leq\\left(\\sum_{i=1}^{n} '
               'a_{i}^{p} m_{i}\\right)^{\\frac{1}{p}}+\\left(\\sum_{i=1}^{n} b_{i}^{p} m_{i}\\right)^{\\frac{1}{p}}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 55',
  'category': 'Cauchy-Schwarz Inequality',
  'names': ['weighted cauchy-schwarz inequality'],
  'statement': 'Let $a_{i}, b_{i} \\in \\mathbb{R}, i=$ $1,2, \\ldots, n$, be real numbers and let $m_{i} \\in \\mathbb{R}^{+}, '
               'i=1,2, \\ldots, n$. Then we have the inequality\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n} a_{i} b_{i} m_{i}\\right)^{2} \\leq\\left(\\sum_{i=1}^{n} a_{i}^{2} '
               'm_{i}\\right)\\left(\\sum_{i=1}^{n} b_{i}^{2} m_{i}\\right)\n'
               '$$\n'
               '\n'
               'Equality occurs iff $\\frac{a_{1}}{b_{1}}=\\frac{a_{2}}{b_{2}}=\\cdots=\\frac{a_{n}}{b_{n}}$.'},
 {'id': 'Theorem 56',
  'category': 'Cauchy-Schwarz Inequality',
  'names': [],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}$ and $b_{1}, b_{2}, \\ldots, b_{n}$ be two sequences of nonnegative real '
               'numbers and $c_{i}>0, i=1,2, \\ldots, n$, such that $\\frac{a_{1}}{c_{1}} \\geq \\frac{a_{2}}{c_{2}} \\geq '
               '\\cdots \\geq$ $\\frac{a_{n}}{c_{n}}$ and $\\frac{b_{1}}{c_{1}} \\geq \\frac{b_{2}}{c_{2}} \\geq \\cdots \\geq '
               '\\frac{b_{n}}{c_{n}}$ (the sequences $\\left(\\frac{a_{i}}{c_{i}}\\right)$ and '
               '$\\left(\\frac{b_{i}}{c_{i}}\\right)$ have the same orientation). Then\n'
               '$$\n'
               '\\begin{equation*}\n'
               '\\sum_{i=1}^{n} \\frac{a_{i} b_{i}}{c_{i}} \\geq \\frac{\\sum_{i=1}^{n} a_{i} \\cdot \\sum_{i=1}^{n} '
               'b_{i}}{\\sum_{i=1}^{n} c_{i}} \\tag{10.1}\n'
               '\\end{equation*}\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\frac{a_{1} b_{1}}{c_{1}}+\\frac{a_{2} b_{2}}{c_{2}}+\\cdots+\\frac{a_{n} b_{n}}{c_{n}} \\geq '
               '\\frac{\\left(a_{1}+a_{2}+\\cdots+a_{n}\\right)\\left(b_{1}+b_{2}+\\cdots+b_{n}\\right)}{c_{1}+c_{2}+\\cdots+c_{n}}\n'
               '$$'},
 {'id': 'Theorem 57',
  'category': "Chebishev's Inequality",
  'names': ["weighted chebishev's inequality"],
  'statement': 'Let $a_{1} \\leq a_{2} \\leq \\cdots \\leq a_{n}$; $b_{1} \\leq b_{2} \\leq \\cdots \\leq b_{n}$ be real numbers '
               'and let $m_{1}, m_{2}, \\ldots, m_{n}$ be non-negative real numbers such that $m_{1}+m_{2}+\\cdots+m_{n}=1$.\n'
               'Then\n'
               '$$\n'
               '\\left(\\sum_{i=1}^{n} a_{i} m_{i}\\right)\\left(\\sum_{i=1}^{n} b_{i} m_{i}\\right) \\leq \\sum_{i=1}^{n} a_{i} '
               'b_{i} m_{i}\n'
               '$$\n'
               '\n'
               'Equality occurs iff $a_{1}=a_{2}=\\cdots=a_{n}$ or $b_{1}=b_{2}=\\cdots=b_{n}$.'},
 {'id': 'Theorem 58',
  'category': 'Inequality Between Means',
  'names': ['power mean inequality'],
  'statement': 'Let $a=\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ be a sequence of positive real numbers and $r \\neq 0$ be '
               'real number. Then $M_{r}(a) \\leq$ $M_{s}(a)$, for any real numbers $r \\leq s$.'},
 {'id': 'Theorem 59',
  'category': 'Inequality Between Means',
  'names': ['weighted power mean inequality'],
  'statement': 'Let $a=\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right)$ be a sequence of positive real numbers, and let '
               '$m=\\left(m_{1}, m_{2}, \\ldots, m_{n}\\right)$ also be a sequence of positive real numbers such that '
               '$m_{1}+m_{2}+\\cdots+m_{n}=1$.\n'
               'Then for each $r \\leq s$ we have\n'
               '$$\n'
               'M_{r}^{m}(a) \\leq M_{s}^{m}(a)\n'
               '$$\n'
               'i.e.\n'
               '$$\n'
               '\\left(m_{1} a_{1}^{r}+m_{2} a_{2}^{r}+\\cdots+m_{n} a_{n}^{r}\\right)^{\\frac{1}{r}} \\leq\\left(m_{1} '
               'a_{1}^{s}+m_{2} a_{2}^{s}+\\cdots+m_{n} a_{n}^{s}\\right)^{\\frac{1}{s}}\n'
               '$$'},
 {'id': 'Theorem 60',
  'category': "Newton's Inequality",
  'names': ["newton's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}>0$ be arbitrary real numbers. Then for each $k=1,2, \\ldots, n-1$, we have\n'
               '$$\n'
               'p_{k-1} p_{k+1} \\leq p_{k}^{2}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $a_{1}=a_{2}=\\cdots=a_{n}$.'},
 {'id': 'Theorem 61',
  'category': "Maclaurin's Inequality",
  'names': ["maclaurin's inequality"],
  'statement': 'Let $a_{1}, a_{2}, \\ldots, a_{n}>0$. Then\n'
               '$$\n'
               'p_{1} \\geq p_{2}^{\\frac{1}{2}} \\geq \\cdots \\geq p_{k}^{\\frac{1}{k}} \\geq \\cdots \\geq '
               'p_{n}^{\\frac{1}{n}}\n'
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
 {'id': 'Theorem 63',
  'category': "Schur's Inequality",
  'names': [],
  'statement': 'Let $x, y, z$ and $a, b, c$ be positive real numbers such that $a \\geq$ $b \\geq c$ or $a \\leq b \\leq c$. '
               'Then we have\n'
               '$$\n'
               'a(x-y)(x-z)+b(y-x)(y-z)+c(z-x)(z-y) \\geq 0\n'
               '$$'},
 {'id': 'Theorem 64',
  'category': "Schur's Inequality",
  'names': [],
  'statement': 'Let $x, y, z \\geq 0$ be real numbers and let $t \\in \\mathbb{R}$. Then we have\n'
               '$$\n'
               'x^{t}(x-y)(x-z)+y^{t}(y-x)(y-z)+z^{t}(z-x)(z-y) \\geq 0\n'
               '$$\n'
               'with equality if and only if $x=y=z$ or $x=y, z=0$ (up to permutation).'},
 {'id': 'Theorem 65',
  'category': "Schur's Inequality",
  'names': [],
  'statement': 'Let $x, y, z>0$. Then $3 x y z+x^{3}+y^{3}+z^{3} \\geq 2\\left((x y)^{3 / 2}+\\right.$ $\\left.(y z)^{3 / 2}+(z '
               'x)^{3 / 2}\\right)$'},
 {'id': 'Theorem 66',
  'category': "Muirhead's Inequality",
  'names': ["muirhead's theorem"],
  'statement': 'Let $x_{1}, x_{2}, \\ldots, x_{n}$ be a sequence of non-negative real numbers and let '
               '$\\left(\\alpha_{i}\\right)$ and $\\left(\\beta_{i}\\right)$ be sequences of positive real numbers such that '
               '$\\left(\\beta_{i}\\right) \\prec\\left(\\alpha_{i}\\right)$. Then\n'
               '$$\n'
               'T\\left[\\beta_{i}\\right] \\leq T\\left[\\alpha_{i}\\right]\n'
               '$$\n'
               '\n'
               'Equality occurs iff $\\left(\\alpha_{i}\\right)=\\left(\\beta_{i}\\right)$ or $x_{1}=x_{2}=\\cdots=x_{n}$.'},
 {'id': 'Theorem 67',
  'category': "Schur's Inequality",
  'names': [],
  'statement': 'Let $k \\in(0,3]$. Then for any $a, b, c \\in \\mathbb{R}^{+}$we have\n'
               '$$\n'
               '(3-k)+k(a b c)^{2 / k}+a^{2}+b^{2}+c^{2} \\geq 2(a b+b c+c a)\n'
               '$$'},
 {'id': 'Theorem 68',
  'category': "Karamata's Inequality",
  'names': ["karamata's inequality"],
  'statement': 'Let $f: I \\rightarrow \\mathbb{R}$ be a convex function on the interval $I \\subseteq \\mathbb{R}$ and let '
               '$\\left(a_{i}\\right)_{i=1}^{n},\\left(b_{i}\\right)_{i=1}^{n}$, where $a_{i}, b_{i} \\in I, i=$ $1,2, \\ldots, '
               'n$, are two sequences, such that $\\left(a_{i}\\right) \\succ\\left(b_{i}\\right)$. Then\n'
               '$$\n'
               'f\\left(a_{1}\\right)+f\\left(a_{2}\\right)+\\cdots+f\\left(a_{n}\\right) \\geq '
               'f\\left(b_{1}\\right)+f\\left(b_{2}\\right)+\\cdots+f\\left(b_{n}\\right)\n'
               '$$'},
 {'id': 'Theorem 69',
  'category': 'Theorems from Differential Calculus',
  'names': ['characterization of monotonic functions'],
  'statement': 'Let $f:(a, b) \\rightarrow \\mathbb{R}$ be a differentiable function on $(a, b)$.\n'
               'If, for all $x \\in(a, b), f^{\\prime}(x) \\geq 0$, then $f$ is a monotone increasing function on the interval '
               '$(a, b)$.\n'
               '\n'
               'If, for all $x \\in(a, b)$, we have $f^{\\prime}(x) \\leq 0$, then $f$ is a monotone decreasing function on the '
               'interval $(a, b)$.\n'
               'If we have strict inequalities then $f$ is a strictly increasing, respectively, strictly decreasing function on '
               '$(a, b)$.'},
 {'id': 'Theorem 70',
  'category': 'Theorems from Differential Calculus',
  'names': [],
  'statement': 'Let $f:[a, b] \\rightarrow \\mathbb{R}$ and $g:[a, b] \\rightarrow \\mathbb{R}$ be functions such that:\n'
               '(i) $f$ and $g$ are continuous on $[a, b]$ and $f(a)=g(a)$;\n'
               '(ii) $f$ and $g$ are differentiable on $(a, b)$;\n'
               '(iii) $f^{\\prime}(x)>g^{\\prime}(x)$, for all $x \\in(a, b)$.\n'
               '\n'
               'Then, for all $x \\in(a, b)$, we have $f(x)>g(x)$.'},
 {'id': 'Theorem 71',
  'category': 'Miscellaneous',
  'names': [],
  'statement': 'Let $x, y, z \\geq 0$ and $p=x+y+z, q=x y+y z+z x, r=x y z$. Then we have:\n'
               '$$\n'
               'N_{1}: p^{3}-4 p q+9 r \\geq 0, \\quad N_{2}: p^{4}-5 p^{2} q+4 q^{2}+6 p r \\geq 0\n'
               '$$'},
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
 {'id': 'Theorem 73',
  'category': 'Miscellaneous',
  'names': [],
  'statement': 'Let $a, b, c$ be real numbers such that $a+b+c=1$ and let\n'
               '$$\n'
               'a b+b c+c a=\\frac{1-q^{2}}{3} \\quad(q \\geq 0)\n'
               '$$\n'
               '\n'
               'Then we have the following inequalities\n'
               '$$\n'
               '\\frac{(1+q)^{2}(1-2 q)}{27} \\leq a b c \\leq \\frac{(1-q)^{2}(1+2 q)}{27}\n'
               '$$'},
 {'id': 'Theorem 74',
  'category': 'Miscellaneous',
  'names': ['generalized'],
  'statement': 'Let $a, b, c$ be real numbers such that $a+b+$ $c=p$.\n'
               'Let $a b+b c+c a=\\frac{p^{2}-q^{2}}{3},(q \\geq 0)$ and $a b c=r$.\n'
               'Then\n'
               '$$\n'
               '\\frac{(p+q)^{2}(p-2 q)}{27} \\leq r \\leq \\frac{(p-q)^{2}(p+2 q)}{27}\n'
               '$$\n'
               '\n'
               'Equality occurs if and only if $(a-b)(b-c)(c-a)=0$.'},
 {'id': 'Theorem 75',
  'category': 'Abstract Concreteness Method',
  'names': [],
  'statement': "If the function $f(a b c, a b+b c+c a, a+b+c)$ is monotonic then $f$ achieves it's maximum and minimum values on "
               '$\\mathbb{R}$ when $(a-b)(b-c)(c-a)=0$, and on $\\mathbb{R}^{+}$when $(a-b)(b-c)(c-a)=0$ or $a b c=0$.'},
 {'id': 'Theorem 76',
  'category': 'Abstract Concreteness Method',
  'names': [],
  'statement': "If the function $f(a b c, a b+b c+c a, a+b+c)$ is a convex function then it achieves it's maximum and minimum "
               'values on $\\mathbb{R}$ when $(a-b)(b-c)(c-a)=0$, and on $\\mathbb{R}^{+}$when $(a-b)(b-c)(c-a)=0$ or $a b '
               'c=0$.'},
 {'id': 'Theorem 77',
  'category': 'Abstract Concreteness Method',
  'names': [],
  'statement': "If the function $f(a b c, a b+b c+c a, a+b+c)$ is a concave function then it achieves it's maximum and minimum "
               'values on $\\mathbb{R}$ when $(a-b)(b-c)(c-a)=0$, and on $\\mathbb{R}^{+}$when $(a-b)(b-c)(c-a)=0$ or $a b '
               'c=0$.'},
 {'id': 'Theorem 78',
  'category': 'Sum of Squares Method',
  'names': ['sos method'],
  'statement': 'Consider the expression $S=S_{a}(b-c)^{2}+$ $S_{b}(a-c)^{2}+S_{c}(a-b)^{2}$, where $S_{a}, S_{b}, S_{c}$ are '
               'functions of $a, b, c$.\n'
               '$1^{\\circ}$ If $S_{a}, S_{b}, S_{c} \\geq 0$ then $S \\geq 0$.\n'
               '$2^{\\circ}$ If $a \\geq b \\geq c$ or $a \\leq b \\leq c$ and $S_{b}, S_{b}+S_{a}, S_{b}+S_{c} \\geq 0$ then $S '
               '\\geq 0$.\n'
               '$3^{\\circ}$ If $a \\geq b \\geq c$ or $a \\leq b \\leq c$ and $S_{a}, S_{c}, S_{a}+2 S_{b}, S_{c}+2 S_{b} \\geq '
               '0$ then $S \\geq 0$.\n'
               '$4^{\\circ}$ If $a \\geq b \\geq c$ and $S_{b}, S_{c}, a^{2} S_{b}+b^{2} S_{a} \\geq 0$ then $S \\geq 0$.\n'
               '$5^{\\circ}$ If $S_{a}+S_{b} \\geq 0$ or $S_{b}+S_{c} \\geq 0$ or $S_{c}+S_{a} \\geq 0\\left(S_{a}+S_{b}+S_{c} '
               '\\geq 0\\right)$ and $S_{a} S_{b}+S_{b} S_{c}+S_{c} S_{a} \\geq 0$ then $S \\geq 0$.'},
 {'id': 'Theorem 79',
  'category': 'SMV Theorem',
  'names': ['smv theorem'],
  'statement': 'Let $F: I \\subset \\mathbb{R}^{n} \\rightarrow \\mathbb{R}$ be a symmetric, continuous, function satisfying '
               '$F\\left(a_{1}, a_{2}, \\ldots, a_{n}\\right) \\geq F\\left(b_{1}, b_{2}, \\ldots, b_{n}\\right)$, where the '
               'sequence $\\left(b_{1}, b_{2}, \\ldots, b_{n}\\right)$ is a sequence obtained from the sequence $\\left(a_{1}, '
               'a_{2}, \\ldots, a_{n}\\right)$ by some predefined transformation ( $a \\Delta$-transformation).\n'
               'Then we have $F\\left(x_{1}, x_{2}, \\ldots, x_{n}\\right) \\geq F(x, x, \\ldots, x)$, with '
               '$x=\\frac{x_{1}+x_{2}+\\cdots+x_{n}}{n}$.'},
 {'id': 'Theorem 80',
  'category': 'Lagrange Multipliers Theorem',
  'names': ['lagrange multipliers theorem'],
  'statement': 'Let $f\\left(x_{1}, x_{2}, \\ldots, x_{m}\\right)$ be a continuous and differentiable function on $I \\subseteq '
               '\\mathbb{R}^{m}$, and let $g_{i}\\left(x_{1}, x_{2}, \\ldots, x_{m}\\right)$ $=0, i=1,2, \\ldots, k$, where '
               '$(k<m)$ are the conditions that must be satisfied. Then the maximum or minimum values of $f$ with the conditions '
               '$g_{i}\\left(x_{1}, x_{2}, \\ldots\\right.$, $\\left.x_{m}\\right)=0, i=1,2, \\ldots, k$, occur at the bounds of '
               'the interval $I$ or occur at the points at which the partial derivatives (according to the variables '
               '$\\left.x_{1}, x_{2}, \\ldots, x_{m}\\right)$ of the function $L=f-\\sum_{i=1}^{k} \\lambda_{i} g_{i}$, are all '
               'zero.'},
 {'id': 'Theorem 81',
  'category': "Heron's Theorem",
  'names': ["heron's formula"],
  'statement': 'Let $a, b, c$ be the sides of a triangle. Then the area of the triangle is given by '
               '$A=\\sqrt{s(s-a)(s-b)(s-c)}$, where $s=\\frac{a+b+c}{2}$ is the semiperimeter of the triangle.'},
 {'id': 'Theorem 82',
  'category': 'Hadwinger-Finsler Inequality',
  'names': ['hadwinger-finsler inequality'],
  'statement': 'If a triangle in the plane has side lengths $a, b$ and $c$ and area $T$, then $$a^2+b^2+c^2 \\geq '
               '(a-b)^2+(b-c)^2+(c-a)^2 + 4\\sqrt{3}T$$.'},
 {'id': 'Theorem 83',
  'category': 'Rearrangement Inequality',
  'names': ["nesbitt's inequality"],
  'statement': 'Let $a, b, c$ be positive real numbers. Then $$\\frac{a}{b+c}+\\frac{b}{c+a}+\\frac{c}{a+b}\\geq\\frac{3}{2}$$.'}]
