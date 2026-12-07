<step>
<title>The sign of one factor $ax+b$</title>
<kind>Fact</kind>
<from>From your background: solving $ax+b>0$.</from>
<idea>A line $ax+b$ crosses zero once. On one side of that point it is positive, on the other side negative.</idea>
<statement>For $a\ne0$, $ax+b$ has the same sign as $a$ when $x>-\frac ba$, and the opposite sign when $x<-\frac ba$.</statement>
<explain>Take $x-1$. It is $0$ at $x=1$. At $x=3$ it is $2>0$; at $x=0$ it is $-1<0$.

Now take $-2x+4$. It is $0$ at $x=2$. At $x=3$ it is $-2<0$, the same sign as $a=-2$; at $x=0$ it is $4>0$.

Why: $ax+b=a\left(x+\frac ba\right)$, and the bracket is positive exactly when $x>-\frac ba$.</explain>
<example>Sign of $3-x$: the root is $3$. Since $a=-1<0$, it is $+$ for $x<3$ and $-$ for $x>3$.</example>
<mistake>Assuming "positive on the right" always. That is true only when $a>0$: $3-x$ is negative to the right of $3$.</mistake>
<practice><q>Where is $2x+6$ negative?</q><hint>Find the root, then look at the sign of $a$.</hint><sol>The root is $-3$ and $a=2>0$, so $2x+6<0$ for $x<-3$. **Answer:** $x<-3$.</sol></practice>
<practice><q>Give the sign of $5-2x$ on each side of its root.</q><hint>Here $a=-2$.</hint><sol>The root is $\frac52$. Since $a=-2<0$: positive for $x<\frac52$, negative for $x>\frac52$.</sol></practice>
<role>Each factor of $x(x-1)(x+1)$ is such a line. Next we combine several of them.</role>
</step>
<step>
<title>The sign of a product is the product of the signs</title>
<kind>Fact</kind>
<from>From Step A: we know each factor's sign.</from>
<idea>To know whether a product is positive, count its negative factors: an even number gives $+$, an odd number gives $-$.</idea>
<statement>A product or quotient of nonzero numbers is positive if it has an even number of negative factors, and negative if it has an odd number.</statement>
<explain>$(-2)(-3)(4)=24>0$: two negative factors. $(-2)(3)(4)=-24<0$: one negative factor.

Division follows the same rule, because $\frac pq=p\cdot\frac1q$ and $\frac1q$ has the same sign as $q$. So the denominator's factors count exactly like the numerator's.</explain>
<example>Sign of $\frac{x-1}{x+2}$ at $x=0$: $x-1=-1$ is negative and $x+2=2$ is positive. One negative factor, so the fraction is negative. Check: $-\frac12<0$ ✓.</example>
<mistake>Treating the denominator differently from the numerator. For the sign, it counts exactly the same.</mistake>
<practice><q>At $x=-\frac12$, find the sign of $x(x-1)(x+1)$ by counting negative factors.</q><hint>Check each of the three factors.</hint><sol>$x<0$, $x-1<0$, $x+1>0$: two negative factors, so the product is positive. Check: $\left(-\frac12\right)\left(-\frac32\right)\left(\frac12\right)=\frac38>0$ ✓.</sol></practice>
<practice><q>Is $\dfrac{(x-3)(x+1)}{x-5}$ positive or negative at $x=4$?</q><hint>Three factors; count the negative ones.</hint><sol>$x-3=1>0$, $x+1=5>0$, $x-5=-1<0$: one negative factor, so it is negative. Check: $\frac{1\cdot5}{-1}=-5$ ✓.</sol></practice>
<role>Putting Step A and Step B in one table gives the sign chart.</role>
</step>
<step>
<title>Sign chart (bảng xét dấu)</title>
<kind>Theorem</kind>
<from>From Steps A and B.</from>
<idea>Mark the roots on the number line. Between two neighbouring roots nothing changes sign, so one check per interval is enough.</idea>
<statement>Let $f(x)=\frac{P(x)}{Q(x)}$, where $P$ and $Q$ are products of factors $ax+b$. Mark every root of every factor. On each interval between neighbouring roots, $f$ keeps one sign, equal to the product of the factors' signs there.</statement>
<explain>Make a table with one column per interval and one row per factor. Fill each row using Step A. Fill the last row by multiplying the signs, using Step B.

Then read off where $f$ has the sign you need. A root of $P$ makes $f=0$. A root of $Q$ makes $f$ undefined, so it is never in the answer.</explain>
<proof>By Step A, a factor $ax+b$ changes sign only at its own root. Inside an interval that contains no root, every factor keeps its sign. By Step B, the sign of $f$ is decided by the factors' signs alone, so it also stays the same on the whole interval.</proof>
<example>For $\frac{2}{x(x-1)(x+1)}$ the roots are $-1, 0, 1$.

| | $(-\infty,-1)$ | $(-1,0)$ | $(0,1)$ | $(1,+\infty)$ |
|---|---|---|---|---|
| $x$ | $-$ | $-$ | $+$ | $+$ |
| $x-1$ | $-$ | $-$ | $-$ | $+$ |
| $x+1$ | $-$ | $+$ | $+$ | $+$ |
| product | $-$ | $+$ | $-$ | $+$ |

The numerator $2$ is positive, so the fraction is positive on $(-1,0)$ and on $(1,+\infty)$.</example>
<mistake>Putting a root of the denominator into the answer. At $x=0$ the fraction does not exist, even if the inequality is $\ge0$.</mistake>
<practice><q>Solve $\dfrac{x-2}{x+3}\ge0$.</q><hint>Roots $-3$ and $2$; only one of them can be included.</hint><sol>For $x<-3$: $\frac{-}{-}=+$. For $-3<x<2$: $\frac{-}{+}=-$. For $x>2$: $+$. $x=2$ gives $0$, so it is included; $x=-3$ is excluded. **Answer:** $(-\infty,-3)\cup[2,+\infty)$.</sol></practice>
<practice><q>Solve $(x+1)(x-4)(2-x)<0$.</q><hint>Roots $-1, 2, 4$. Watch the sign of $2-x$.</hint><sol>$x<-1$: $(-)(-)(+)=+$. $-1<x<2$: $(+)(-)(+)=-$. $2<x<4$: $(+)(-)(-)=+$. $x>4$: $(+)(+)(-)=-$. **Answer:** $(-1,2)\cup(4,+\infty)$. Check $x=0$: $1\cdot(-4)\cdot2=-8<0$ ✓.</sol></practice>
<practice><q>Solve $\dfrac{1}{x}\le\dfrac{1}{x+2}$. (This is close to the original problem.)</q><hint>First use Theorem 1's safe move: subtract, then combine.</hint><sol>$\frac1x-\frac1{x+2}=\frac{2}{x(x+2)}\le0$. The numerator is positive, so we need $x(x+2)<0$: roots $-2$ and $0$, negative between them. **Answer:** $(-2,0)$. Check $x=-1$: $-1\le1$ ✓.</sol></practice>
<role>The solution uses it to find where $\frac{2}{x(x-1)(x+1)}\ge0$.</role>
</step>