<step>
<title>Adding keeps the order</title>
<kind>Fact</kind>
<from>From your background: comparing numbers on the number line.</from>
<idea>If you slide two numbers the same distance along the number line, the one on the left stays on the left.</idea>
<statement>If $a<b$, then $a+c<b+c$ for every number $c$. In particular, $A\ge B \iff A-B\ge0$.</statement>
<explain>Start with numbers: $2<5$. Add $-7$ to both: $-5<-2$. Still true. Both points moved 7 places to the left together, so their order did not change.

This gives us a move that is **always safe**: subtract the right side from both sides. Then every inequality becomes "something compared with $0$", whatever $x$ is.</explain>
<example>$$\frac{1}{x}\ge 1 \iff \frac1x-1\ge0 \iff \frac{1-x}{x}\ge0.$$ We only subtracted $1$ and found a common denominator. Nothing was multiplied.</example>
<mistake>Forgetting to change the sign of the term you move. $\frac1x\ge1$ does **not** become $\frac1x+1\ge0$. Test $x=-1$: the original says $-1\ge1$ (false), but the wrong version says $0\ge0$ (true). The two are not the same inequality.</mistake>
<practice><q>Rewrite $\dfrac{3}{x-2}<1$ as one fraction compared with $0$.</q><hint>Subtract $1$ from both sides, then use the common denominator $x-2$.</hint><sol>$$\frac{3}{x-2}-1=\frac{3-(x-2)}{x-2}=\frac{5-x}{x-2}.$$ **Answer:** $\dfrac{5-x}{x-2}<0$.</sol></practice>
<practice><q>Rewrite $\dfrac{x}{x+1}\ge\dfrac12$ as one fraction compared with $0$.</q><hint>Common denominator $2(x+1)$.</hint><sol>$$\frac{x}{x+1}-\frac12=\frac{2x-(x+1)}{2(x+1)}=\frac{x-1}{2(x+1)}.$$ **Answer:** $\dfrac{x-1}{2(x+1)}\ge0$.</sol></practice>
<role>Gives us a safe first move. Next we ask what goes wrong when we multiply instead.</role>
</step>
<step>
<title>Multiplying by a negative flips the order</title>
<kind>Fact</kind>
<from>From Step A: comparing with $0$.</from>
<idea>Multiplying by a negative number mirrors the number line, so left and right swap places.</idea>
<statement>Let $a<b$. If $c>0$ then $ac<bc$. If $c<0$ then $ac>bc$.</statement>
<explain>Numbers first: $2<5$. Multiply by $3$: $6<15$, still true. Multiply by $-1$: we get $-2$ and $-5$, and now $-2>-5$. The order flipped.

Why does this always happen? By Step A, $a<b$ means $b-a>0$. Now $bc-ac=(b-a)\,c$. A positive number times $c$ has the same sign as $c$. So $bc-ac$ is positive when $c>0$ and negative when $c<0$.</explain>
<example>Solve $-3x<6$. Divide by $-3$, which is negative, so flip: $x>-2$. Check with $x=0$: $0<6$ ✓.</example>
<mistake>Forgetting to flip: $-3x<6 \Rightarrow x<-2$ is wrong. Test $x=-3$: $-3\cdot(-3)=9<6$ is false, yet $-3<-2$.</mistake>
<practice><q>Solve $-2x+4\ge 10$.</q><hint>Subtract $4$, then divide by $-2$.</hint><sol>$-2x\ge6$. Dividing by $-2$ flips the sign: $x\le-3$. Check $x=-4$: $8+4=12\ge10$ ✓. **Answer:** $x\le-3$.</sol></practice>
<practice><q>Solve $\dfrac{x-1}{-5}>2$.</q><hint>Multiply both sides by $-5$.</hint><sol>Multiplying by $-5$ flips the sign: $x-1<-10$, so $x<-9$. Check $x=-10$: $\frac{-11}{-5}=2.2>2$ ✓. **Answer:** $x<-9$.</sol></practice>
<role>If the multiplier is an expression such as $x-1$, its sign changes with $x$. The theorem says what to do then.</role>
</step>
<step>
<title>Only multiply by something whose sign you know</title>
<kind>Theorem</kind>
<from>From Steps A and B.</from>
<idea>You may multiply both sides by an expression only where you know its sign. Otherwise, compare with $0$ instead.</idea>
<statement>Multiplying $A<B$ by an expression $E(x)$ keeps the direction where $E(x)>0$ and reverses it where $E(x)<0$. So if the sign of $E(x)$ changes over the domain, cross-multiplying (nhân chéo) is **not** allowed.</statement>
<explain>Look at $\frac1x\ge1$. Cross-multiplying gives $1\ge x$, which includes $x=-1$. But $\frac{1}{-1}=-1\ge1$ is false.

What went wrong? At $x=-1$ the multiplier $x$ is negative, so by Step B the sign should have flipped. One single inequality cannot be right for both positive and negative $x$.

Two safe ways out: split into cases where the sign is known, or use Step A (compare with $0$) and then find the sign of one fraction.</explain>
<proof>Fix a value of $x$ in the domain. Then $E(x)$ is just a number. By Step B, multiplying keeps the direction if that number is positive and reverses it if it is negative. If $E(x)$ is positive for some $x$ and negative for others, the correct direction differs between them, so no single "cross-multiplied" inequality can be right for all $x$. Step A never depends on a sign, so moving everything to one side is always safe.</proof>
<example>Solve $\frac{3}{x-2}<1$ by cases.
- If $x>2$: $x-2>0$, so $3<x-2$, which gives $x>5$.
- If $x<2$: $x-2<0$, so flip: $3>x-2$, which gives $x<5$; together with $x<2$ this is $x<2$.

**Answer:** $(-\infty,2)\cup(5,+\infty)$. Cross-multiplying would have given only $x>5$.</example>
<mistake>Writing $\frac{A}{B}\ge\frac{C}{D}\Rightarrow AD\ge BC$ without first knowing that $BD>0$.</mistake>
<practice><q>Solve $\dfrac{1}{x}\ge1$ by splitting into the cases $x>0$ and $x<0$.</q><hint>In the case $x<0$, remember to flip.</hint><sol>Case $x>0$: multiply by $x$: $1\ge x$, so $0<x\le1$. Case $x<0$: multiply by $x$ and flip: $1\le x$, impossible when $x<0$. **Answer:** $(0,1]$.</sol></practice>
<practice><q>Solve $\dfrac{2}{x+1}>1$ by cases.</q><hint>The cases are $x>-1$ and $x<-1$.</hint><sol>Case $x>-1$: $2>x+1$, so $x<1$, giving $-1<x<1$. Case $x<-1$: flip: $2<x+1$, so $x>1$, impossible. Check $x=0$: $2>1$ ✓; $x=-2$: $-2>1$ ✗. **Answer:** $(-1,1)$.</sol></practice>
<practice><q>A student writes $\dfrac{x+2}{x-1}\ge 2\Rightarrow x+2\ge 2x-2\Rightarrow x\le4$. Find the correct answer and say which values the student got wrong.</q><hint>Redo it with the cases $x>1$ and $x<1$.</hint><sol>Case $x>1$: $x+2\ge2x-2$, so $x\le4$, giving $1<x\le4$. Case $x<1$: flip: $x+2\le2x-2$, so $x\ge4$, impossible. **Answer:** $(1,4]$. The student wrongly kept every $x<1$; for example $x=0$ gives $\frac{2}{-1}=-2\ge2$, which is false.</sol></practice>
<role>The solution never multiplies by $x(x-1)(x+1)$, whose sign changes; it moves everything to one side instead.</role>
</step>