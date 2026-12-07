## Problem
Solve $$\frac{1}{x-1}+\frac{1}{x+1}\ge\frac{2}{x}.$$

## Answer
$$x\in(-1,0)\cup(1,+\infty)$$

## Solution
1. **Domain.** The denominators must be nonzero: $x\ne0$, $x\ne1$, $x\ne-1$.
2. **No cross-multiplying.** The sign of $x(x-1)(x+1)$ changes with $x$, so multiplying both sides by it could reverse the inequality on part of the domain. Instead, **move everything to one side**.
3. **Common denominator.** $\frac{1}{x-1}+\frac{1}{x+1}=\frac{2x}{(x-1)(x+1)}$, so the inequality is $$\frac{2x}{(x-1)(x+1)}-\frac{2}{x}=\frac{2x^2-2(x^2-1)}{x(x-1)(x+1)}=\frac{2}{x(x-1)(x+1)}\ge0.$$
4. **Sign chart.** The numerator $2$ is positive and never $0$, so we need $x(x-1)(x+1)>0$. The critical points are $-1,0,1$:

| $x$ | $(-\infty,-1)$ | $(-1,0)$ | $(0,1)$ | $(1,+\infty)$ |
|---|---|---|---|---|
| $x$ | $-$ | $-$ | $+$ | $+$ |
| $x-1$ | $-$ | $-$ | $-$ | $+$ |
| $x+1$ | $-$ | $+$ | $+$ | $+$ |
| $x(x-1)(x+1)$ | $-$ | $+$ | $-$ | $+$ |

5. **Read off and check.** $x\in(-1,0)\cup(1,+\infty)$; the endpoints are excluded because each makes a denominator $0$. Check in the original: $x=2$ gives $1+\tfrac13\ge1$ ✓, and $x=\tfrac12$ gives $-2+\tfrac23\ge4$, false, so it is correctly excluded.

## Key ideas used
- Domain of a rational expression
- Multiplying an inequality by a quantity of unknown sign is not allowed
- Moving all terms to one side and combining fractions
- Sign chart for a product or quotient of linear factors
- Checking test points in the original inequality