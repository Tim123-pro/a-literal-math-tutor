<start>You can already solve linear and quadratic inequalities and find the sign of $ax+b$. The new part is a variable in the denominator. We build two theorems from what you know, then put them together.</start>
<theorem>
<name>Multiplying an inequality by an expression</name>
<statement>If $a<b$ and $c>0$ then $ac<bc$; if $c<0$ then $ac>bc$. So you may multiply both sides only by an expression whose sign you know.</statement>
<used>Explains why the solution moves everything to one side instead of multiplying by $x(x-1)(x+1)$.</used>
<chain>
<s>Adding keeps the order</s>
<s>Multiplying by a negative flips the order</s>
</chain>
</theorem>
<theorem>
<name>Sign chart for a product or quotient (bảng xét dấu)</name>
<statement>If $f(x)=\frac{P(x)}{Q(x)}$ where $P$ and $Q$ are products of factors $ax+b$, then $f$ keeps one sign between neighbouring roots, and that sign is the product of the factors' signs.</statement>
<used>Finds where $\frac{2}{x(x-1)(x+1)}$ is positive.</used>
<chain>
<s>The sign of one factor $ax+b$</s>
<s>The sign of a product is the product of the signs</s>
</chain>
</theorem>
<finish>First write the domain: $x\ne0$, $x\ne\pm1$. Theorem 1 says we must not multiply by $x(x-1)(x+1)$, because its sign changes; so we move everything to the left and combine: $\frac{2}{x(x-1)(x+1)}\ge0$. Theorem 2 gives the sign of this fraction on each interval, so the answer is $x\in(-1,0)\cup(1,+\infty)$.</finish>
<mcq>
<topic>Multiplying an inequality</topic>
<theorem_ref>1</theorem_ref>
<q>If $a<b$ and $c<0$, which is true?</q>
<option_a>$ac<bc$</option_a>
<option_b>$ac>bc$</option_b>
<option_c>$ac=bc$</option_c>
<option_d>It depends on $a$ and $b$</option_d>
<correct>B</correct>
<why>Multiplying by a negative number reverses the inequality.</why>
</mcq>
<mcq>
<topic>Inequalities with fractions</topic>
<theorem_ref>1</theorem_ref>
<q>What is a safe first step for $\dfrac{x+1}{x-3}\ge\dfrac{2}{x}$?</q>
<option_a>Cross-multiply: $x(x+1)\ge2(x-3)$</option_a>
<option_b>Multiply both sides by $x(x-3)$</option_b>
<option_c>Bring everything to one side: $\dfrac{x+1}{x-3}-\dfrac{2}{x}\ge0$</option_c>
<option_d>Square both sides</option_d>
<correct>C</correct>
<why>Subtracting keeps the direction for every $x$. A and B assume $x(x-3)>0$, which is not always true.</why>
</mcq>
<mcq>
<topic>Sign chart</topic>
<theorem_ref>2</theorem_ref>
<q>On the interval $(-1,0)$, the sign of $x(x-1)(x+1)$ is:</q>
<option_a>Negative</option_a>
<option_b>Zero</option_b>
<option_c>It changes inside the interval</option_c>
<option_d>Positive</option_d>
<correct>D</correct>
<why>$x<0$, $x-1<0$, $x+1>0$: two negative factors, so the product is positive.</why>
</mcq>
<mcq>
<topic>Endpoints of the answer</topic>
<theorem_ref>2</theorem_ref>
<q>For $\dfrac{x-2}{x+3}\ge0$, which points belong to the answer?</q>
<option_a>$x=2$ only</option_a>
<option_b>$x=-3$ only</option_b>
<option_c>Both $x=2$ and $x=-3$</option_c>
<option_d>Neither</option_d>
<correct>A</correct>
<why>$x=2$ makes the fraction $0$, which satisfies $\ge0$. $x=-3$ makes the denominator $0$, so the fraction does not exist there.</why>
</mcq>