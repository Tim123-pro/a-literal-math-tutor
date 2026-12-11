import random
def sub(p, q): return (p[0] - q[0], p[1] - q[1])
def add(p, q): return (p[0] + q[0], p[1] + q[1])
def mul(p, k): return (p[0] * k, p[1] * k)
def dot(p, q): return p[0] * q[0] + p[1] * q[1]
def cross(p, q): return p[0] * q[1] - p[1] * q[0]
def d(p, q): return math.sqrt(dot(sub(p, q), sub(p, q)))
def LL(a, b, c, e):
    u, v = sub(b, a), sub(e, c); k = cross(sub(c, a), v) / cross(u, v); return add(a, mul(u, k))
def foot(p, a, b):
    u = sub(b, a); return add(a, mul(u, dot(sub(p, a), u) / dot(u, u)))
def cc(a, b, c):
    ax, ay = a; bx, by = b; cx, cy = c; D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    ux = ((ax*ax+ay*ay)*(by-cy)+(bx*bx+by*by)*(cy-ay)+(cx*cx+cy*cy)*(ay-by))/D
    uy = ((ax*ax+ay*ay)*(cx-bx)+(bx*bx+by*by)*(ax-cx)+(cx*cx+cy*cy)*(bx-ax))/D
    return (ux, uy)
def lc_other(a, b, o, known):
    u = sub(b, a); t1 = dot(sub(known, a), u) / dot(u, u); t2 = -2 * dot(sub(a, o), u) / dot(u, u) - t1
    return add(a, mul(u, t2))
def cc_other(o1, o2, known):
    u = sub(o2, o1); k = dot(sub(known, o1), u) / dot(u, u); f = add(o1, mul(u, k)); return sub(mul(f, 2), known)
worst = 0.0
rnd = random.Random(7)
for _ in range(3):
    A = (rnd.uniform(-0.3, 0.3), rnd.uniform(1.0, 1.6)); B = (-1.0 + rnd.uniform(-0.2, 0.2), 0.0); C = (1.3 + rnd.uniform(-0.2, 0.2), 0.0)
    a, b, c = d(B, C), d(C, A), d(A, B)
    I = mul(add(add(mul(A, a), mul(B, b)), mul(C, c)), 1 / (a + b + c))
    D, E, F = foot(I, B, C), foot(I, C, A), foot(I, A, B)
    G = add(B, mul(sub(C, B), rnd.uniform(0.1, 0.9)))
    H = LL(E, F, D, add(D, sub(G, A)))
    J = LL(G, H, A, D); L = LL(E, F, B, C)
    O = cc(A, D, G); K = lc_other(G, H, O, G); Q = cc(E, F, J); P = cc_other(Q, O, K); S = cc(I, D, L)
    worst = max(worst, abs(d(Q, K) - d(Q, E)), abs(d(S, P) - d(S, I)))
print("a) K on (FJE), b) P on (IDL): largest residual", worst)
answer = worst < 1e-9
