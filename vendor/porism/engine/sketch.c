/* Numerical diagrams: one random picture that satisfies the constructions of a problem. */
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "porism.h"
#include "sketch.h"

#define PI 3.14159265358979323846

static vec V(double x, double y) { return (vec){x, y}; }
static vec add(vec a, vec b) { return V(a.x + b.x, a.y + b.y); }
static vec sub(vec a, vec b) { return V(a.x - b.x, a.y - b.y); }
static vec mul(vec a, double k) { return V(a.x * k, a.y * k); }
static double dot(vec a, vec b) { return a.x * b.x + a.y * b.y; }
static double cross_(vec a, vec b) { return a.x * b.y - a.y * b.x; }
/* Curves this close to touching do touch. The square root would turn a rounding error of 1e-16 in
 * the discriminant into an error of 1e-8 in the point. */
#define TOUCH 1e-10

static double norm(vec a) { return sqrt(dot(a, a)); }
static double dist(vec a, vec b) { return norm(sub(a, b)); }
static vec turn90(vec a) { return V(-a.y, a.x); }
static double arg_(vec a) { return atan2(a.y, a.x); }
static vec polar(double t) { return V(cos(t), sin(t)); }
static vec mid(vec a, vec b) { return mul(add(a, b), 0.5); }

static double unif(uint64_t *rng, double lo, double hi) {
  return lo + (hi - lo) * ((double)(mix64(rng) >> 11) * 0x1p-53);
}
static double sign(uint64_t *rng) { return (mix64(rng) & 1) ? 1.0 : -1.0; }
/* One draw per statement: C leaves the order of arguments open, and every compiler has to draw the
 * same diagram. */
static vec in_square(uint64_t *rng) {
  const double y = unif(rng, -1, 1), x = unif(rng, -1, 1);
  return (vec){x, y};
}

static locus line(vec p, vec u) { return (locus){LINE, p, u, 0, 0, {{0, 0}, {0, 0}}}; }
static locus ray(vec p, vec u) { return (locus){RAY, p, u, 0, 0, {{0, 0}, {0, 0}}}; }
static locus circle(vec c, double r) { return (locus){CIRCLE, c, {0, 0}, r, 0, {{0, 0}, {0, 0}}}; }

static int meet_ll(vec p, vec u, vec q, vec v, vec *out) {
  double d = cross_(u, v);
  if (fabs(d) < 1e-9 * norm(u) * norm(v)) return 0;
  *out = add(p, mul(u, cross_(sub(q, p), v) / d));
  return isfinite(out->x) && isfinite(out->y);
}

static vec foot(vec p, vec a, vec b) {
  vec u = sub(b, a);
  return add(a, mul(u, dot(sub(p, a), u) / dot(u, u)));
}

static int circumcentre(vec a, vec b, vec c, vec *o) {
  return meet_ll(mid(a, b), turn90(sub(b, a)), mid(a, c), turn90(sub(c, a)), o);
}

static int meet(const locus *a, const locus *b, vec *out) {
  if (a->k == CIRCLE && b->k != CIRCLE) return meet(b, a, out);
  if (a->k != CIRCLE && b->k != CIRCLE) return meet_ll(a->p, a->u, b->p, b->u, out);
  if (a->k != CIRCLE) {
    vec f = foot(b->p, a->p, add(a->p, a->u));
    double h2 = b->r * b->r - dot(sub(f, b->p), sub(f, b->p));
    if (h2 < -TOUCH * b->r * b->r) return 0;
    vec w = mul(a->u, h2 > TOUCH * b->r * b->r ? sqrt(h2) / norm(a->u) : 0);
    int n = 0;
    vec c[2] = {add(f, w), sub(f, w)};
    for (int i = 0; i < 2; i++)
      if (a->k == LINE || dot(sub(c[i], a->p), a->u) > 0) out[n++] = c[i];
    return n;
  }
  vec d = sub(b->p, a->p);
  double D = norm(d);
  if (D < 1e-9) return 0;
  double t = (D * D + a->r * a->r - b->r * b->r) / (2 * D), h2 = a->r * a->r - t * t;
  if (h2 < -TOUCH * a->r * a->r) return 0;
  vec m = add(a->p, mul(d, t / D)), w = mul(turn90(d), h2 > TOUCH * a->r * a->r ? sqrt(h2) / D : 0);
  out[0] = add(m, w);
  out[1] = sub(m, w);
  return 2;
}

/* The circle of points that see ab under the directed angle phi. */
static int arc(vec a, vec b, double phi, locus *l) {
  vec o;
  if (!meet_ll(mid(a, b), turn90(sub(b, a)), a, polar(arg_(sub(b, a)) - phi + PI / 2), &o)) return 0;
  *l = circle(o, dist(o, a));
  return 1;
}

static vec incentre(vec a, vec b, vec c, double sa) {
  double la = sa * dist(b, c), lb = dist(c, a), lc = dist(a, b);
  return mul(add(add(mul(a, la), mul(b, lb)), mul(c, lc)), 1 / (la + lb + lc));
}

static vec orthocentre(vec a, vec b, vec c) {
  vec h = a;
  meet_ll(a, turn90(sub(c, b)), b, turn90(sub(a, c)), &h);
  return h;
}

/* Draw one construction. Returns 0 on failure, 1 if `l` holds a locus or candidate points for the
 * single new point, 2 if the new points were placed directly. */
int sketch_call(const call *q, vec *P, int nold, double scale, uint64_t *rng, locus *l) {
  const uint8_t *g = q->arg;
#define A(i) P[g[i]]
#define PUT(i, value) (P[g[i]] = (value))
#define ONE(value) (l->k = POINTS, l->n = 1, l->c[0] = (value), 1)
  double w = unif(rng, 0.5, 1.5), h = unif(rng, 0.6, 1.6), s = unif(rng, 0.3, 1.0), t;
  vec u, v, o;
  int fresh = 0;
  switch (definitions[q->def].sketch) {
    case SK_FREE:
      for (int i = 0; i < q->narg; i++) {
        do u = in_square(rng); while (dot(u, u) > 1);
        PUT(i, nold ? mul(u, scale) : u);
      }
      if (q->narg == 3) {
        double area = fabs(cross_(sub(A(1), A(0)), sub(A(2), A(0))));
        double m = fmax(dist(A(0), A(1)), fmax(dist(A(1), A(2)), dist(A(2), A(0))));
        if (area < 0.35 * m * m) return 0;
      }
      return 2;
    case SK_QUADRANGLE:
    case SK_EQDIA: {
      double l1 = 2, l2 = definitions[q->def].sketch == SK_EQDIA ? 2 : unif(rng, 1.4, 2.6);
      double p = unif(rng, 0.3, 0.7), r = unif(rng, 0.3, 0.7);
      v = polar(unif(rng, 0.25, 0.75) * PI);
      PUT(0, V(-p * l1, 0));
      PUT(2, V((1 - p) * l1, 0));
      PUT(1, mul(v, -r * l2));
      PUT(3, mul(v, (1 - r) * l2));
      fresh = 1;
      break;
    }
    case SK_PENTAGON:
      for (int i = 0; i < 5; i++) {
        const double far = unif(rng, 0.8, 1.2), shift = unif(rng, -0.2, 0.2);
        PUT(i, mul(polar(2 * PI * (i + shift) / 5), far));
      }
      fresh = 1;
      break;
    case SK_ISO: PUT(0, V(0, h)), PUT(1, V(-w / 2, 0)), PUT(2, V(w / 2, 0)); fresh = 1; break;
    case SK_RIGHT: PUT(0, V(0, 0)), PUT(1, V(w, 0)), PUT(2, V(0, h)); fresh = 1; break;
    case SK_RISOS: PUT(0, V(0, 0)), PUT(1, V(1, 0)), PUT(2, V(0, sign(rng))); fresh = 1; break;
    case SK_EQUILATERAL:
      PUT(0, V(0, 0)), PUT(1, V(1, 0)), PUT(2, mul(polar(sign(rng) * PI / 3), 1)); fresh = 1; break;
    case SK_TRIANGLE12:
      PUT(0, V(0, 0)), PUT(1, V(1, 0)), PUT(2, mul(polar(unif(rng, 0.2, 0.8) * PI), 2)); fresh = 1; break;
    case SK_TRAPEZOID:
      PUT(0, V(unif(rng, -0.4, 0.6), h)), PUT(1, add(A(0), V(s, 0)));
      PUT(2, V(w + 0.3, 0)), PUT(3, V(0, 0)); fresh = 1; break;
    case SK_EQTRAPEZOID:
      PUT(0, V(-s / 2, h)), PUT(1, V(s / 2, h)), PUT(2, V(w, 0)), PUT(3, V(-w, 0)); fresh = 1; break;
    case SK_RTRAPEZOID:
      PUT(0, V(0, h)), PUT(1, V(s, h)), PUT(2, V(w + 0.3, 0)), PUT(3, V(0, 0)); fresh = 1; break;
    case SK_EQQUADRANGLE:
      PUT(0, V(0, 0)), PUT(1, V(w, 0));
      PUT(2, add(A(1), mul(polar(unif(rng, 0.3, 0.7) * PI), h)));
      PUT(3, mul(polar(unif(rng, 0.3, 0.7) * PI), h)); fresh = 1; break;
    case SK_RECTANGLE: h *= 0.8; w += 0.2; goto rectangle;
    case SK_ISQUARE: h = w;
    rectangle:
      PUT(0, V(0, 0)), PUT(1, V(w, 0)), PUT(2, V(w, h)), PUT(3, V(0, h)); fresh = 1; break;
    case SK_SQUARE:
      v = mul(turn90(sub(A(1), A(0))), sign(rng));
      PUT(2, add(A(1), v)), PUT(3, add(A(0), v));
      return 2;
    case SK_PARALLELOGRAM:
      u = sub(A(0), A(1)), v = sub(A(2), A(1));
      if (fabs(cross_(u, v)) < 1e-6 * norm(u) * norm(v)) return 0;
      PUT(3, add(A(0), v));
      return 2;
    case SK_SHIFT: PUT(0, sub(add(A(1), A(2)), A(3))); return 2;
    case SK_EQTRIANGLE:
      v = mul(turn90(sub(A(2), A(1))), sqrt(3) / 2);
      l->k = POINTS, l->n = 2;
      l->c[0] = add(mid(A(1), A(2)), v), l->c[1] = sub(mid(A(1), A(2)), v);
      return 1;
    case SK_NSQUARE: return ONE(sub(A(1), turn90(sub(A(2), A(1)))));
    case SK_PSQUARE: return ONE(add(A(1), turn90(sub(A(2), A(1)))));

    case SK_LINE: *l = line(A(1), sub(A(2), A(1))); return 1;
    case SK_OPLINE: *l = ray(A(1), sub(A(1), A(2))); return 1;
    case SK_PLINE: *l = line(A(1), sub(A(3), A(2))); return 1;
    case SK_TLINE: *l = line(A(1), turn90(sub(A(3), A(2)))); return 1;
    case SK_TANGENT_AT: *l = line(A(1), turn90(sub(A(2), A(1)))); return 1;
    case SK_BLINE: *l = line(mid(A(1), A(2)), turn90(sub(A(2), A(1)))); return 1;
    case SK_ALINE:
      t = arg_(sub(A(2), A(1))) - (arg_(sub(A(5), A(4))) - arg_(sub(A(3), A(4))));
      *l = ray(A(1), mul(polar(t), scale));
      return 1;
    case SK_BISECTOR:
      u = sub(A(1), A(2)), v = sub(A(3), A(2));
      *l = ray(A(2), mul(add(mul(u, 1 / norm(u)), mul(v, 1 / norm(v))), scale / 2));
      return 1;
    case SK_AMIRROR:
      t = 2 * arg_(sub(A(3), A(2))) - arg_(sub(A(1), A(2)));
      *l = ray(A(2), mul(polar(t), scale));
      return 1;
    case SK_SANGLE:
      *l = ray(A(1), mul(polar(arg_(sub(A(0), A(1))) + q->num * PI / 180), scale));
      return 1;
    case SK_CIRCLE: *l = circle(A(1), dist(A(1), A(2))); return 1;
    case SK_DIA: *l = circle(mid(A(1), A(2)), dist(A(1), A(2)) / 2); return 1;
    case SK_CIRCUM:
      if (!circumcentre(A(1), A(2), A(3), &o)) return 0;
      *l = circle(o, dist(o, A(1)));
      return 1;
    case SK_EQDISTANCE: *l = circle(A(1), dist(A(2), A(3))); return 1;
    case SK_APOLLONIUS: /* XA : XC = EF : GH */
      t = dist(A(3), A(4)) / dist(A(5), A(6));
      if (fabs(t - 1) < 1e-9) *l = line(mid(A(1), A(2)), turn90(sub(A(2), A(1))));
      else *l = circle(mul(sub(A(1), mul(A(2), t * t)), 1 / (1 - t * t)), t * dist(A(1), A(2)) / fabs(1 - t * t));
      return 1;
    case SK_ALINE2: return arc(A(1), A(2), arg_(sub(A(5), A(4))) - arg_(sub(A(3), A(4))), l);
    case SK_EQANGLE3: return arc(A(1), A(2), arg_(sub(A(5), A(3))) - arg_(sub(A(4), A(3))), l);
    case SK_EQANGLE2:
      t = unif(rng, 0.05, 0.95) * PI;
      if (!meet_ll(A(1), polar(arg_(sub(A(2), A(1))) + t), A(3), polar(arg_(sub(A(2), A(3))) - t), &o))
        return 0;
      return ONE(o);

    case SK_MIDPOINT: return ONE(mid(A(1), A(2)));
    case SK_MIRROR: return ONE(sub(mul(A(2), 2), A(1)));
    case SK_REFLECT: return ONE(sub(mul(foot(A(1), A(2), A(3)), 2), A(1)));
    case SK_FOOT: return ONE(foot(A(1), A(2), A(3)));
    case SK_CIRCUMCENTRE: return circumcentre(A(1), A(2), A(3), &o) ? ONE(o) : 0;
    case SK_ORTHOCENTRE: return ONE(orthocentre(A(1), A(2), A(3)));
    case SK_INCENTRE: return ONE(incentre(A(1), A(2), A(3), 1));
    case SK_EXCENTRE: return ONE(incentre(A(1), A(2), A(3), -1));
    case SK_INCENTRE2:
    case SK_EXCENTRE2:
      o = incentre(A(4), A(5), A(6), definitions[q->def].sketch == SK_INCENTRE2 ? 1 : -1);
      PUT(0, foot(o, A(5), A(6))), PUT(1, foot(o, A(6), A(4))), PUT(2, foot(o, A(4), A(5)));
      PUT(3, o);
      return 2;
    case SK_CENTROID:
    case SK_NINEPOINTS:
      PUT(0, mid(A(5), A(6))), PUT(1, mid(A(6), A(4))), PUT(2, mid(A(4), A(5)));
      if (definitions[q->def].sketch == SK_CENTROID) PUT(3, mul(add(add(A(4), A(5)), A(6)), 1 / 3.0));
      else if (circumcentre(A(0), A(1), A(2), &o)) PUT(3, o);
      else return 0;
      return 2;

    case SK_LL: return meet_ll(A(1), sub(A(2), A(1)), A(3), sub(A(4), A(3)), &o) ? ONE(o) : 0;
    case SK_LP: return meet_ll(A(1), sub(A(2), A(1)), A(3), sub(A(5), A(4)), &o) ? ONE(o) : 0;
    case SK_LT: return meet_ll(A(1), sub(A(2), A(1)), A(3), turn90(sub(A(5), A(4))), &o) ? ONE(o) : 0;
    case SK_PP: return meet_ll(A(1), sub(A(3), A(2)), A(4), sub(A(6), A(5)), &o) ? ONE(o) : 0;
    case SK_TT:
      return meet_ll(A(1), turn90(sub(A(3), A(2))), A(4), turn90(sub(A(6), A(5))), &o) ? ONE(o) : 0;
    case SK_LC: return ONE(sub(mul(foot(A(2), A(1), A(3)), 2), A(3)));
    case SK_CC: return ONE(sub(mul(foot(A(3), A(1), A(2)), 2), A(3)));

    case SK_TRISEGMENT:
      PUT(0, add(mul(A(2), 2 / 3.0), mul(A(3), 1 / 3.0)));
      PUT(1, add(mul(A(2), 1 / 3.0), mul(A(3), 2 / 3.0)));
      return 2;
    case SK_TRISECT: {
      double a0 = arg_(sub(A(2), A(3))), d = remainder(arg_(sub(A(4), A(3))) - a0, 2 * PI);
      if (!meet_ll(A(3), polar(a0 + d / 3), A(2), sub(A(4), A(2)), &u)) return 0;
      if (!meet_ll(A(3), polar(a0 + 2 * d / 3), A(2), sub(A(4), A(2)), &v)) return 0;
      PUT(0, u), PUT(1, v);
      return 2;
    }
    case SK_TANGENT: {
      locus c1 = circle(A(3), dist(A(3), A(4))), c2 = circle(mid(A(2), A(3)), dist(A(2), A(3)) / 2);
      vec two[2];
      if (meet(&c1, &c2, two) != 2 || dist(two[0], two[1]) < 1e-3 * scale) return 0;
      int k = mix64(rng) & 1;
      PUT(0, two[k]), PUT(1, two[1 - k]);
      return 2;
    }
    case SK_CCTANGENT0:
    case SK_CCTANGENT: {
      int four = definitions[q->def].sketch == SK_CCTANGENT, b = four ? 4 : 2;
      vec c1 = A(b), c2 = A(b + 2), d = sub(c2, c1);
      double r1 = dist(c1, A(b + 1)), r2 = dist(c2, A(b + 3)), D = norm(d);
      if (fabs(r1 - r2) >= D) return 0;
      double al = acos((r1 - r2) / D), sg = sign(rng);
      u = polar(arg_(d) + sg * al), v = polar(arg_(d) - sg * al);
      PUT(0, add(c1, mul(u, r1))), PUT(1, add(c2, mul(u, r2)));
      if (four) PUT(2, add(c1, mul(v, r1))), PUT(3, add(c2, mul(v, r2)));
      return 2;
    }
    case SK_3PEQ:
      o = add(A(4), mul(sub(A(5), A(4)), unif(rng, -0.5, 1.5)));
      if (!meet_ll(A(3), sub(A(4), A(3)), sub(mul(o, 2), A(3)), sub(A(5), A(3)), &u)) return 0;
      PUT(2, o), PUT(0, u), PUT(1, sub(mul(o, 2), u));
      return 2;
    case SK_2L1C: {
      vec a = A(4), b = A(5), c = A(6);
      o = A(7);
      double R = dist(o, a);
      u = sub(a, c), v = sub(b, c);
      vec bis = add(mul(u, 1 / norm(u)), mul(v, sign(rng) / norm(v)));
      bis = mul(bis, 1 / norm(bis));
      double k = fabs(cross_(bis, u)) / norm(u), sg = sign(rng);
      /* |c + t bis - o| = R - sg k t */
      vec e = sub(c, o);
      double qa = 1 - k * k, qb = 2 * (dot(e, bis) + sg * R * k), qc = dot(e, e) - R * R;
      double disc = qb * qb - 4 * qa * qc;
      if (disc < 0) return 0;
      t = (-qb + sign(rng) * sqrt(disc)) / (2 * qa);
      if (fabs(t) < 1e-3 * R) return 0;
      vec i = add(c, mul(bis, t)), n = sub(i, o);
      if (norm(n) < 1e-6 * R) return 0;
      n = mul(n, R / norm(n));
      vec z1 = add(o, n), z2 = sub(o, n);
      double rho = fabs(k * t);
      PUT(0, foot(i, a, c)), PUT(1, foot(i, b, c));
      PUT(2, fabs(dist(z1, i) - rho) < fabs(dist(z2, i) - rho) ? z1 : z2), PUT(3, i);
      return 2;
    }
    case SK_E5128: {
      vec y = mid(A(2), A(3)), two[2];
      locus dy = line(A(5), sub(y, A(5))), c = circle(A(4), dist(A(4), A(3)));
      if (meet(&dy, &c, two) != 2) return 0;
      PUT(1, y), PUT(0, dist(two[0], A(5)) > dist(two[1], A(5)) ? two[0] : two[1]);
      return 2;
    }
    default: return 0;
  }
  if (fresh) {
    vec r = polar(unif(rng, 0, 2 * PI));
    const double flip = sign(rng);
    vec at = nold ? mul(in_square(rng), scale) : V(0, 0);
    for (int i = 0; i < q->narg; i++) {
      vec p = V(A(i).x, flip * A(i).y);
      PUT(i, add(at, mul(V(p.x * r.x - p.y * r.y, p.x * r.y + p.y * r.x), nold ? scale : 1)));
    }
  }
  return 2;
#undef A
#undef PUT
#undef ONE
}

static vec sample(const locus *l, double scale, uint64_t *rng) {
  double t;
  switch (l->k) {
    case LINE:
      t = unif(rng, 0, 1) < 0.6 ? unif(rng, 0.15, 0.85) : unif(rng, -0.8, 1.8);
      return add(l->p, mul(l->u, t));
    case RAY: return add(l->p, mul(l->u, unif(rng, 0.2, 1.3) * scale / norm(l->u)));
    case CIRCLE: return add(l->p, mul(polar(unif(rng, 0, 2 * PI)), l->r));
    default: return l->c[mix64(rng) % (uint64_t)l->n];
  }
}

static double distance_to(const locus *l, vec p) {
  switch (l->k) {
    case LINE:
    case RAY: return fabs(cross_(l->u, sub(p, l->p))) / norm(l->u);
    case CIRCLE: return fabs(dist(p, l->p) - l->r);
    default: return l->n == 1 ? dist(p, l->c[0]) : fmin(dist(p, l->c[0]), dist(p, l->c[1]));
  }
}

/* Where the loci of a clause meet, at most in two places. */
int sketch_meet(const clause *c, const locus *l, double scale, vec *out) {
  vec cand[4];
  int n = 0, m = 0;
  if (c->ncall == 1) {
    n = l[0].n;
    memcpy(cand, l[0].c, sizeof l[0].c);
  } else if (l[0].k == POINTS || l[1].k == POINTS) {
    const locus *a = l[0].k == POINTS ? &l[0] : &l[1], *b = a == &l[0] ? &l[1] : &l[0];
    for (int i = 0; i < a->n; i++)
      if (distance_to(b, a->c[i]) < 1e-8 * scale) cand[n++] = a->c[i];
  } else {
    n = meet(&l[0], &l[1], cand);
  }
  for (int i = 0; i < n; i++) {
    int ok = isfinite(cand[i].x) && isfinite(cand[i].y);
    for (int j = 2; j < c->ncall && ok; j++) ok = distance_to(&l[j], cand[i]) < 1e-8 * scale;
    if (ok) out[m++] = cand[i];
  }
  return m;
}

/* The same for a new point: it may only lie on the points of `twins`. */
static int meeting(const clause *c, const locus *l, const vec *P, double scale, uint64_t twins, vec *out) {
  const int n = sketch_meet(c, l, scale, out);
  int m = 0;
  for (int i = 0; i < n; i++) {
    int ok = 1;
    for (int j = 0; j < c->pt[0] && ok; j++) ok = (twins >> j & 1) || dist(out[i], P[j]) > 1e-6 * scale;
    if (ok) out[m++] = out[i];
  }
  return m;
}

double sketch_size(const vec *P, int n) {
  double scale = 0;
  for (int i = 0; i < n; i++)
    for (int j = 0; j < i; j++) scale = fmax(scale, dist(P[i], P[j]));
  return scale == 0 ? 1 : scale;
}

static int place(const problem *p, int k, vec *P, uint64_t *rng, uint64_t twins) {
  const clause *c = &p->cl[k];
  const int first = c->pt[0];
  const double scale = sketch_size(P, first);
  if (c->fixed) {
    for (int i = 0; i < c->npt; i++) P[c->pt[i]] = V(c->fx[i], c->fy[i]);
    return 1;
  }
  locus l[4];
  for (int j = 0; j < c->ncall; j++) {
    int r = sketch_call(&c->calls[j], P, first, scale, rng, &l[j]);
    if (!r) return 0;
    if (r == 2) return c->ncall == 1;
  }
  if (c->ncall == 1 && l[0].k != POINTS) {
    P[first] = sample(&l[0], scale, rng);
    return isfinite(P[first].x) && isfinite(P[first].y);
  }
  vec cand[4];
  const int m = meeting(c, l, P, scale, twins, cand);
  if (!m) return 0;
  const vec at = cand[mix64(rng) % (uint64_t)m];
  if (norm(at) > 1e4) return 0;
  P[first] = at;
  return 1;
}

int sketch_clause(const problem *p, int k, vec *P, uint64_t *rng) { return place(p, k, P, rng, 0); }

double sketch_quality(const vec *P, int n) {
  double lo = 1e300, hi = 0;
  for (int i = 0; i < n; i++)
    for (int j = 0; j < i; j++) {
      double d = dist(P[i], P[j]);
      lo = fmin(lo, d);
      hi = fmax(hi, d);
    }
  return n < 2 ? 1 : lo / hi;
}

/* directed angle from line ab to line cd, in degrees modulo 180 */
static double between(const vec *P, const uint8_t *q) {
  vec u = sub(P[q[1]], P[q[0]]), v = sub(P[q[3]], P[q[2]]);
  return atan2(cross_(u, v), dot(u, v)) * 180 / PI;
}
static int zero180(double x, double tol) { return fabs(remainder(x, 180)) < tol * 60; }

int fact_holds(const fact *f, const vec *P, double tol) {
  const uint8_t *p = f->p;
#define D(i, j) dist(P[p[i]], P[p[j]])
  switch (f->pred) {
    case P_COLL:
      for (int i = 2; i < f->n; i++) {
        uint8_t q[4] = {p[0], p[1], p[0], p[i]};
        if (!zero180(between(P, q), tol)) return 0;
      }
      return 1;
    case P_PARA: return zero180(between(P, p), tol);
    case P_PERP: return zero180(between(P, p) - 90, tol);
    case P_CONG: return fabs(D(0, 1) - D(2, 3)) < tol * (D(0, 1) + D(2, 3));
    case P_EQANGLE: return zero180(between(P, p) - between(P, p + 4), tol);
    case P_EQRATIO: return fabs(D(0, 1) * D(6, 7) - D(2, 3) * D(4, 5)) < tol * (D(0, 1) * D(6, 7) + D(2, 3) * D(4, 5));
    case P_CYCLIC:
      for (int i = 3; i < f->n; i++) {
        uint8_t q[8] = {p[2], p[0], p[2], p[1], p[i], p[0], p[i], p[1]};
        if (!zero180(between(P, q) - between(P, q + 4), tol)) return 0;
      }
      return 1;
    case P_MIDP: {
      uint8_t q[4] = {p[0], p[1], p[0], p[2]};
      return zero180(between(P, q), tol) && fabs(D(0, 1) - D(0, 2)) < tol * D(1, 2);
    }
    case P_SIMTRI:
    case P_CONTRI: {
      double a = D(0, 1) / D(3, 4), b = D(1, 2) / D(4, 5), c = D(2, 0) / D(5, 3);
      if (f->pred == P_CONTRI && fabs(a - 1) > tol) return 0;
      return fabs(a - b) < tol * a && fabs(b - c) < tol * b;
    }
    case P_RCONST: return fabs(D(0, 1) * f->num[1] - D(2, 3) * f->num[0]) < tol * D(0, 1) * f->num[1];
    case P_ACONST: {
      uint8_t q[4] = {p[1], p[0], p[1], p[2]};
      return zero180(between(P, q) - f->num[0], tol);
    }
    default: return 0;
  }
#undef D
}

/* A picture in which points may coincide, if they cannot help it. */
int sketch_loose(const problem *p, vec *best, uint64_t *rng, int tries, int wanted) {
  vec P[MAXP], apart[MAXP];
  double top = 1e-3;
  int found = 0;
  for (int i = 0; i < tries && found < wanted; i++) {
    int ok = 1, n = 0;
    for (int k = 0; k < p->nclause && ok; k++) ok = place(p, k, P, rng, ~0ull);
    if (!ok) continue;
    const double scale = sketch_size(P, p->npt);
    for (int j = 0; j < p->npt; j++) {
      int fresh = 1;
      for (int e = 0; e < n && fresh; e++) fresh = dist(apart[e], P[j]) > 1e-9 * scale;
      if (fresh) apart[n++] = P[j];
    }
    const double q = sketch_quality(apart, n);
    if (q <= top) continue;
    top = q;
    found++;
    memcpy(best, P, (size_t)p->npt * sizeof(vec));
  }
  return found;
}

int sketch_problem(const problem *p, vec *best, uint64_t *rng, int tries, int wanted) {
  vec P[MAXP];
  double top = 0;
  int found = 0, given = 0;
  for (int k = 0; k < p->nclause; k++) given |= p->cl[k].fixed;
  for (int i = 0; i < tries && found < wanted; i++) {
    int ok = 1;
    for (int k = 0; k < p->nclause && ok; k++) ok = sketch_clause(p, k, P, rng);
    if (!ok) continue;
    if (p->has_goal && !fact_holds(&p->goal, P, 1e-7)) continue;
    double q = sketch_quality(P, p->npt);
    if (q < 1e-3 && !given) continue;
    if (!found++ || q > top) {
      top = q;
      memcpy(best, P, (size_t)p->npt * sizeof(vec));
    }
  }
  if (!found) return 0;
  /* turn the picture so that no direction sits at the wrap-around 0 = 180 degrees */
  vec r = polar(unif(rng, 0, 2 * PI));
  double scale = 0;
  for (int i = 0; i < p->npt; i++)
    for (int j = 0; j < i; j++) scale = fmax(scale, dist(best[i], best[j]));
  for (int i = 0; i < p->npt; i++) {
    vec q = mul(best[i], 1 / scale);
    best[i] = V(q.x * r.x - q.y * r.y, q.x * r.y + q.y * r.x);
  }
  return found;
}

/* ---------- the same figure, moved a little ---------- */

/* How far a picture is from a fact: polynomials that vanish when it holds. */
static int misses(const fact *h, const vec *P, double *r) {
  const uint8_t *p = h->p;
  int n = 0;
#define S(i, j) sub(P[p[j]], P[p[i]])
#define Q(i, j) dot(S(i, j), S(i, j))
#define TURN(u, v) V(dot(u, v), cross_(u, v))
  switch (h->pred) {
    case P_COLL:
      for (int i = 2; i < h->n; i++) r[n++] = cross_(S(0, 1), S(0, i));
      break;
    case P_PARA: r[n++] = cross_(S(0, 1), S(2, 3)); break;
    case P_PERP: r[n++] = dot(S(0, 1), S(2, 3)); break;
    case P_CONG: r[n++] = Q(0, 1) - Q(2, 3); break;
    case P_EQANGLE: r[n++] = cross_(TURN(S(0, 1), S(2, 3)), TURN(S(4, 5), S(6, 7))); break;
    case P_EQRATIO: r[n++] = Q(0, 1) * Q(6, 7) - Q(2, 3) * Q(4, 5); break;
    case P_CYCLIC:
      for (int i = 3; i < h->n; i++) r[n++] = cross_(TURN(S(2, 0), S(2, 1)), TURN(S(i, 0), S(i, 1)));
      break;
    case P_MIDP: r[n++] = cross_(S(0, 1), S(0, 2)), r[n++] = Q(0, 1) - Q(0, 2); break;
    case P_CONTRI: r[n++] = Q(0, 1) - Q(3, 4); /* fall through */
    case P_SIMTRI:
      r[n++] = Q(0, 1) * Q(4, 5) - Q(1, 2) * Q(3, 4);
      r[n++] = Q(1, 2) * Q(5, 3) - Q(2, 0) * Q(4, 5);
      break;
    case P_RCONST: r[n++] = Q(0, 1) * h->num[1] * h->num[1] - Q(2, 3) * h->num[0] * h->num[0]; break;
    case P_ACONST: r[n++] = cross_(TURN(S(1, 0), S(1, 2)), polar(h->num[0] * PI / 180)); break;
  }
  return n;
#undef S
#undef Q
#undef TURN
}

enum { MOVERS = 16, MISSES = 40 }; /* coordinates and equations of one clause */

static int all_misses(const fact *h, int nh, const vec *P, double *r) {
  int n = 0;
  for (int i = 0; i < nh && n + 8 <= MISSES; i++) n += misses(&h[i], P, r + n);
  return n;
}

/* The equations of clause k, linearised at the picture and scaled to unit gradients: J dx = -r. */
static int linearise(const problem *p, int k, vec *P, double *r, double J[MISSES][MOVERS]) {
  const clause *c = &p->cl[k];
  fact h[16];
  const int nh = clause_facts(p, k, h, 16), nr = all_misses(h, nh, P, r), nx = 2 * c->npt;
  double hi[MISSES], lo[MISSES];
  for (int j = 0; j < nx; j++) {
    vec *q = &P[c->pt[j / 2]];
    double *x = j & 1 ? &q->y : &q->x;
    const double was = *x, d = 1e-6;
    *x = was + d;
    all_misses(h, nh, P, hi);
    *x = was - d;
    all_misses(h, nh, P, lo);
    *x = was;
    for (int i = 0; i < nr; i++) J[i][j] = (hi[i] - lo[i]) / (2 * d);
  }
  for (int i = 0; i < nr; i++) {
    double g = 0;
    for (int j = 0; j < nx; j++) g += J[i][j] * J[i][j];
    g = g > 1e-20 ? 1 / sqrt(g) : 0;
    for (int j = 0; j < nx; j++) J[i][j] *= g;
    r[i] *= g;
  }
  return nr;
}

/* In how many ways the points of clause k can move while the points before them stay. */
int sketch_freedom(const problem *p, int k, const vec *pts) {
  vec P[MAXP];
  double r[MISSES], J[MISSES][MOVERS];
  memcpy(P, pts, (size_t)p->npt * sizeof *P);
  const int nr = linearise(p, k, P, r, J), nx = 2 * p->cl[k].npt;
  int rank = 0;
  for (int j = 0; j < nx && rank < nr; j++) {
    int top = rank;
    for (int i = rank; i < nr; i++)
      if (fabs(J[i][j]) > fabs(J[top][j])) top = i;
    if (fabs(J[top][j]) < 1e-6) continue;
    for (int a = 0; a < nx; a++) {
      const double t = J[top][a];
      J[top][a] = J[rank][a];
      J[rank][a] = t;
    }
    for (int i = rank + 1; i < nr; i++) {
      const double m = J[i][j] / J[rank][j];
      for (int a = j; a < nx; a++) J[i][a] -= m * J[rank][a];
    }
    rank++;
  }
  return nx - rank;
}

/* Move the points of clause k, as little as possible, to where its facts hold: Newton's method. */
int sketch_pull(const problem *p, int k, vec *P) {
  const clause *c = &p->cl[k];
  const int nx = 2 * c->npt;
  double r[MISSES], J[MISSES][MOVERS];
  for (int round = 0; round < 40; round++) {
    const int nr = linearise(p, k, P, r, J);
    if (!nr) return 1;
    double A[MOVERS][MOVERS + 1] = {{0}};
    for (int i = 0; i < nr; i++)
      for (int a = 0; a < nx; a++) {
        for (int b = 0; b < nx; b++) A[a][b] += J[i][a] * J[i][b];
        A[a][nx] -= J[i][a] * r[i];
      }
    for (int a = 0; a < nx; a++) A[a][a] += 1e-12; /* what the facts leave free stays */
    double step = 0;
    for (int a = 0; a < nx; a++) { /* the matrix is positive definite: no pivoting */
      if (!(A[a][a] > 0)) return 0;
      for (int b = 0; b < nx; b++) {
        if (b == a) continue;
        const double m = A[b][a] / A[a][a];
        for (int j = a; j <= nx; j++) A[b][j] -= m * A[a][j];
      }
    }
    for (int j = 0; j < nx; j++) {
      const double d = A[j][nx] / A[j][j];
      vec *q = &P[c->pt[j / 2]];
      if (j & 1) q->y += d;
      else q->x += d;
      step = fmax(step, fabs(d));
    }
    if (!isfinite(step) || step > 10) return 0;
    if (step < 1e-15 || (step < 1e-12 && round > 6)) return 1;
  }
  return 0;
}

static vec nearest_on(const locus *l, vec p) {
  if (l->k == CIRCLE) return add(l->p, mul(sub(p, l->p), l->r / dist(p, l->p)));
  return foot(p, l->p, add(l->p, l->u));
}

/* Put the points of clause k back on their loci, as near as possible to where they are. Where two
 * places are possible, the nearer one has to be clearly nearer. */
static int follow(const problem *p, int k, vec *P, uint64_t twins, uint64_t *rng) {
  const clause *c = &p->cl[k];
  const int first = c->pt[0];
  const double scale = sketch_size(P, first);
  const vec was = P[first];
  vec cand[4];
  locus l[4];
  if (c->npt > 1) return sketch_pull(p, k, P);
  for (int j = 0; j < c->ncall; j++) {
    /* this one draws a random point of a curve that is no line or circle */
    const int curve = definitions[c->calls[j].def].sketch == SK_EQANGLE2;
    const int r = curve ? 2 : sketch_call(&c->calls[j], P, first, scale, rng, &l[j]);
    if (!r) return 0;
    if (r == 1) continue;
    P[first] = was;
    return sketch_pull(p, k, P);
  }
  if (c->ncall == 1 && l[0].k != POINTS) {
    P[first] = nearest_on(&l[0], was);
    return 1;
  }
  const int n = meeting(c, l, P, scale, twins, cand);
  int best = 0;
  for (int i = 1; i < n; i++)
    if (dist(cand[i], was) < dist(cand[best], was)) best = i;
  for (int i = 0; i < n; i++)
    if (dist(cand[i], cand[best]) > 1e-6 * scale && dist(cand[i], was) < 2 * dist(cand[best], was)) return 0;
  P[first] = cand[best];
  return n > 0;
}

/* The same figure, moved a little: every point takes small steps in a direction of its own, and
 * goes back to where its construction wants it. That moves the points that are free and keeps the
 * choice where a construction has two solutions. The picture has size about 1; `far` is the length
 * of the way, which is halved until it works. */
int sketch_near(const problem *p, const vec *from, vec *to, double far, uint64_t *rng) {
  enum { STEPS = 12 };
  uint64_t twins[MAXP] = {0}; /* two names for one point are allowed if they were there before */
  for (int j = 0; j < p->npt; j++)
    for (int i = 0; i < j; i++)
      if (dist(from[i], from[j]) < 1e-7) twins[j] |= 1ull << i;
  for (int again = 0; again < 10; again++, far /= 2) {
    vec way[MAXP];
    int ok = 1;
    for (int i = 0; i < p->npt; i++) way[i] = mul(in_square(rng), far / STEPS), to[i] = from[i];
    for (int s = 0; s < STEPS && ok; s++)
      for (int k = 0; k < p->nclause && ok; k++) {
        const clause *c = &p->cl[k];
        vec was[8];
        for (int i = 0; i < c->npt; i++) {
          was[i] = to[c->pt[i]];
          to[c->pt[i]] = add(was[i], way[c->pt[i]]);
        }
        ok = follow(p, k, to, twins[c->pt[0]], rng);
        for (int i = 0; i < c->npt && ok; i++) ok = dist(to[c->pt[i]], was[i]) < 0.2 * fmax(1, norm(was[i]));
      }
    if (ok) return 1;
  }
  return 0;
}

/* ---------- a picture from outside ---------- */

#define DEG (180 / PI)

static double apart(vec a, vec b) { return hypot(a.x - b.x, a.y - b.y); }

static int by_size(const void *a, const void *b) {
  const double x = *(const double *)a, y = *(const double *)b;
  return (x > y) - (x < y);
}

/* The largest distance; but one point far away, where lines meet that are almost parallel, does not
 * make the rest of the figure small. */
static double extent(const vec *at, int n) {
  double *d = malloc((size_t)(n * n + 1) * sizeof *d);
  int m = 0;
  for (int i = 0; i < n; i++)
    for (int j = 0; j < i; j++) d[m++] = apart(at[i], at[j]);
  qsort(d, (size_t)m, sizeof *d, by_size);
  const double size = m ? fmin(d[m - 1], 5 * d[m / 2]) : 0;
  free(d);
  return size;
}

/* Size one, and directions that keep away from 0 = 180 degrees. */
void sketch_upright(vec *at, int n, uint64_t *rng) {
  const double size = extent(at, n);
  double best = -1, turn = 0;
  for (int k = 0; k < 24; k++) {
    const double t = (double)(mix64(rng) >> 11) * 0x1p-53 * 180;
    double least = 180;
    for (int i = 0; i < n; i++)
      for (int j = 0; j < i; j++)
        if (apart(at[i], at[j]) > 1e-9 * size)
          least = fmin(least, fabs(remainder(atan2(at[i].y - at[j].y, at[i].x - at[j].x) * DEG + t, 180)));
    if (least > best) best = least, turn = t / DEG;
  }
  const double c = cos(turn) / (size > 0 ? size : 1), s = sin(turn) / (size > 0 ? size : 1);
  const vec o = at[0];
  for (int i = 0; i < n; i++) {
    const double x = at[i].x - o.x, y = at[i].y - o.y;
    at[i] = (vec){x * c - y * s, x * s + y * c};
  }
}
