/* The rules. Each one looks at candidate facts from the diagram, asks the systems which sides of a
 * theorem already follow, and adds the other side. */
#include <math.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>

#include "porism.h"

const char *const rule_name[NRULE] = {
    [R_GIVEN] = "given",
    [R_LINE] = "line",
    [R_CIRCLE] = "circle",
    [R_ISOSCELES] = "isosceles",
    [R_BASE] = "base-angles",
    [R_CENTRE] = "centre",
    [R_ONCIRCLE] = "on-circle",
    [R_KITE] = "perpendicular-bisector",
    [R_MEDIAN] = "median",
    [R_AA] = "AA",
    [R_SAS] = "SAS",
    [R_SSS] = "SSS",
    [R_BISECTOR] = "bisector",
    [R_RATIO] = "bisector-converse",
    [R_SPLIT] = "split",
    [R_THALES] = "thales",
    [R_PARALLEL] = "thales-converse",
    [R_BETWEEN] = "between",
    [R_STRAIGHT] = "straight",
    [R_SCALE] = "scale",
    [R_PYTHAGORAS] = "pythagoras",
    [R_ALTITUDE] = "pythagoras-converse",
    [R_STEWART] = "stewart",
    [R_PLACE] = "stewart-converse",
    [R_POWER] = "power",
    [R_RADICAL] = "power-converse",
    [R_SINES] = "sines",
    [R_ARCSINE] = "arcsine",
    [R_SAME] = "same-point",
    [R_CEVA] = "ceva",
};

#define VAR(i, j) pair_var[i][j]
#define X(sys_, i, j) (f->sys[sys_].x[VAR(i, j)])
#define D(i, j) X(DIR, i, j)
#define L(i, j) X(LOG, i, j)
#define PTS(...) (const uint8_t[]){__VA_ARGS__}, (int)sizeof((const uint8_t[]){__VA_ARGS__})
#define PREM(...) (const rel[]){__VA_ARGS__}, (int)(sizeof((const rel[]){__VA_ARGS__}) / sizeof(rel))
#define DROP(list, i) ((list).v[i] = (list).v[--(list).n])

static fe sq(const figure *f, int i, int j) { return i == j ? 0 : X(SQR, i, j); }
static fe turns(int k) { return fe_int(180 * k); }
static int on_line(const figure *f, int a, int b, int c) { return D(a, b) == D(a, c) && D(a, b) == D(b, c); }
static rel coll(const figure *f, int a, int b, int c) { return rel_parallel(f, a, b, a, c); }

/* ---------- lines, circles, isosceles triangles ---------- */

static void rule_line(figure *f) {
  for (int i = 0; i < f->triples.n; i++) {
    triple *t = &f->triples.v[i];
    if (t->ok) continue;
    const int a = t->a, m = t->m, b = t->b;
    const int x = D(a, m) == D(a, b), y = D(m, b) == D(a, b), z = D(a, m) == D(m, b);
    int p, q, r;
    if (x + y + z == 3) {
      t->ok = 1;
      continue;
    }
    if (x) p = a, q = m, r = b;
    else if (y) p = b, q = m, r = a;
    else if (z) p = m, q = a, r = b;
    else {
      rel s = rel_new(LEN);
      rel_put(&s, VAR(a, m), 1);
      rel_put(&s, VAR(m, b), 1);
      rel_put(&s, VAR(a, b), -1);
      if (figure_implies(f, &s)) {
        rel c = coll(f, a, m, b);
        figure_add(f, &c, R_STRAIGHT, PTS((uint8_t)a, (uint8_t)m, (uint8_t)b), &s, 1);
      }
      continue;
    }
    rel c = rel_parallel(f, q, r, p, q);
    figure_add(f, &c, R_LINE, PTS((uint8_t)p, (uint8_t)q, (uint8_t)r), PREM(coll(f, p, q, r)));
  }
}

/* angle ACB = angle ADB, hence angle BAC = angle BDC */
static void add_circle(figure *f, uint8_t a, uint8_t b, uint8_t c, uint8_t d) {
  rel r = rel_corner(f, a, b, c, d, b, c, 1);
  figure_add(f, &r, R_CIRCLE, PTS(a, b, c, d), PREM(rel_corner(f, c, a, b, d, a, b, 1)));
}

static void rule_circle(figure *f) {
  for (int i = 0; i < f->quads.n; i++) {
    const quad q = f->quads.v[i];
    const fe s1 = fe_add(D(q.a, q.b), D(q.c, q.d)), s2 = fe_add(D(q.a, q.c), D(q.b, q.d)),
             s3 = fe_add(D(q.a, q.d), D(q.b, q.c));
    const int e12 = fe_sub(s1, s2) == turns(q.k12), e13 = fe_sub(s1, s3) == turns(q.k13),
              e23 = fe_sub(s2, s3) == turns(q.k13 - q.k12);
    if (e12 + e13 + e23 == 3) {
      DROP(f->quads, i--);
      continue;
    }
    if (e23) add_circle(f, q.a, q.b, q.c, q.d);
    else if (e12) add_circle(f, q.b, q.c, q.a, q.d);
    else if (e13) add_circle(f, q.b, q.d, q.a, q.c);
  }
}

static rel base_angles(const figure *f, int o, int a, int b) {
  rel r = rel_new(DIR);
  rel_put(&r, VAR(a, b), 2);
  rel_put(&r, VAR(o, a), -1);
  rel_put(&r, VAR(o, b), -1);
  rel_angle(f, &r, 0);
  return r;
}

static rel to_centre(const figure *f, int o, int a, int b, int c) {
  rel r = rel_new(DIR);
  rel_put(&r, VAR(o, a), 1);
  rel_put(&r, VAR(b, c), 1);
  rel_put(&r, VAR(a, b), -1);
  rel_put(&r, VAR(a, c), -1);
  rel_angle(f, &r, 90);
  return r;
}

static void rule_vee(figure *f) {
  for (int i = 0; i < f->vees.n; i++) {
    const vee k = f->vees.v[i];
    const int len = L(k.o, k.a) == L(k.o, k.b);
    const int ang = fe_sub(fe_add(D(k.a, k.b), D(k.a, k.b)), fe_add(D(k.o, k.a), D(k.o, k.b))) == turns(k.k);
    if (k.flat || (len && ang)) {
      DROP(f->vees, i--);
      continue;
    }
    if (!len && !ang) continue;
    rel x = rel_equal(k.o, k.a, k.o, k.b), y = base_angles(f, k.o, k.a, k.b);
    if (len) figure_add(f, &y, R_ISOSCELES, PTS(k.o, k.a, k.b), &x, 1);
    else figure_add(f, &x, R_BASE, PTS(k.o, k.a, k.b), &y, 1);
  }
}

static void rule_hub(figure *f) {
  const fe right = fe_int(90);
  for (int i = 0; i < f->hubs.n; i++) {
    const hub h = f->hubs.v[i];
    const fe la = L(h.o, h.a), lb = L(h.o, h.b), lc = L(h.o, h.c);
    const int ang = fe_sub(fe_add(D(h.o, h.a), D(h.b, h.c)), fe_add(D(h.a, h.b), D(h.a, h.c))) ==
                    fe_add(right, turns(h.k));
    if (la == lb && la == lc) {
      if (ang) {
        DROP(f->hubs, i--);
        continue;
      }
      rel r = to_centre(f, h.o, h.a, h.b, h.c);
      figure_add(f, &r, R_CENTRE, PTS(h.o, h.a, h.b, h.c),
                 PREM(rel_equal(h.o, h.a, h.o, h.b), rel_equal(h.o, h.a, h.o, h.c)));
    } else if (ang && (la == lb || la == lc)) {
      const uint8_t b = la == lb ? h.b : h.c, c = la == lb ? h.c : h.b;
      rel r = rel_equal(h.o, h.a, h.o, c);
      figure_add(f, &r, R_ONCIRCLE, PTS(h.o, h.a, b, c),
                 PREM(rel_equal(h.o, h.a, h.o, b), to_centre(f, h.o, h.a, h.b, h.c)));
    } else if (h.flat && lb == lc && D(h.o, h.b) == D(h.o, h.c)) {
      rel p = rel_perp(f, h.a, h.b, h.a, h.c);
      if (!figure_implies(f, &p)) continue;
      rel r = rel_equal(h.o, h.a, h.o, h.b);
      figure_add(f, &r, R_MEDIAN, PTS(h.o, h.a, h.b, h.c),
                 PREM(coll(f, h.o, h.b, h.c), rel_equal(h.o, h.b, h.o, h.c), p));
    }
  }
}

static void rule_kite(figure *f) {
  for (int i = 0; i < f->kites.n; i++) {
    const kite k = f->kites.v[i];
    const int p = L(k.p, k.a) == L(k.p, k.b), q = L(k.q, k.a) == L(k.q, k.b);
    rel x = rel_perp(f, k.p, k.q, k.a, k.b);
    const int c = figure_implies(f, &x);
    if (p + q + c == 3) DROP(f->kites, i--);
    if (p + q + c != 2) continue;
    rel y = rel_equal(k.p, k.a, k.p, k.b), z = rel_equal(k.q, k.a, k.q, k.b);
    if (!c) figure_add(f, &x, R_KITE, PTS(k.p, k.q, k.a, k.b), PREM(y, z));
    else if (!p) figure_add(f, &y, R_KITE, PTS(k.p, k.q, k.a, k.b), PREM(z, x));
    else figure_add(f, &z, R_KITE, PTS(k.p, k.q, k.a, k.b), PREM(y, x));
  }
}

/* ---------- similar triangles ---------- */

static void rule_twin(figure *f) {
  for (int i = 0; i < f->twins.n; i++) {
    const twin w = f->twins.v[i];
    const uint8_t *t = w.t, *u = w.u;
    fe tc[3], d[3];
    for (int e = 0; e < 3; e++) {
      const int g = (e + 1) % 3, h = (e + 2) % 3;
      const fe a = fe_sub(D(t[e], t[h]), D(t[e], t[g])), b = fe_sub(D(u[e], u[h]), D(u[e], u[g]));
      tc[e] = w.sign > 0 ? fe_sub(a, b) : fe_add(a, b);
      d[e] = fe_sub(L(t[g], t[h]), L(u[g], u[h]));
    }
    const int ang[3] = {tc[0] == turns(w.k0), tc[1] == turns(w.k1), tc[2] == turns(-w.k0 - w.k1)};
    const int eq[3] = {d[1] == d[2], d[2] == d[0], d[0] == d[1]}; /* sides that meet at vertex e */
    const int na = ang[0] + ang[1] + ang[2], ne = eq[0] + eq[1] + eq[2];
    if (na == 3 && ne == 3) {
      DROP(f->twins, i--);
      continue;
    }
    int rule, e = 0;
    if (na == 3) rule = R_AA;
    else if (ne == 3) rule = R_SSS;
    else {
      rule = R_SAS;
      while (e < 3 && !(ang[e] && eq[e])) e++;
      if (e == 3) continue;
    }
    const uint8_t a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3];
    const uint8_t p = u[e], q = u[(e + 1) % 3], r = u[(e + 2) % 3];
    const rel A = rel_corner(f, a, b, c, p, q, r, w.sign), B = rel_corner(f, b, c, a, q, r, p, w.sign);
    const rel RA = rel_ratio(a, b, a, c, p, q, p, r), RB = rel_ratio(b, c, b, a, q, r, q, p);
    const uint8_t pt[6] = {a, b, c, p, q, r};
    if (rule == R_AA) {
      const rel prem[2] = {A, B};
      figure_add(f, &RA, rule, pt, 6, prem, 2);
      figure_add(f, &RB, rule, pt, 6, prem, 2);
    } else if (rule == R_SSS) {
      const rel prem[2] = {RA, RB};
      figure_add(f, &A, rule, pt, 6, prem, 2);
      figure_add(f, &B, rule, pt, 6, prem, 2);
    } else {
      const rel prem[2] = {A, RA};
      figure_add(f, &B, rule, pt, 6, prem, 2);
      figure_add(f, &RB, rule, pt, 6, prem, 2);
    }
  }
}

static void rule_bisect(figure *f) {
  for (int i = 0; i < f->bisects.n; i++) {
    const bisect b = f->bisects.v[i];
    if (!on_line(f, b.d, b.b, b.c)) continue;
    const int ang = fe_sub(fe_add(D(b.a, b.d), D(b.a, b.d)), fe_add(D(b.a, b.b), D(b.a, b.c))) == turns(b.k);
    const int len = fe_sub(L(b.a, b.b), L(b.a, b.c)) == fe_sub(L(b.d, b.b), L(b.d, b.c));
    if (ang && len) DROP(f->bisects, i--);
    if (ang == len) continue;
    rel x = rel_new(DIR), y = rel_ratio(b.a, b.b, b.a, b.c, b.d, b.b, b.d, b.c), c = coll(f, b.d, b.b, b.c);
    rel_put(&x, VAR(b.a, b.d), 2);
    rel_put(&x, VAR(b.a, b.b), -1);
    rel_put(&x, VAR(b.a, b.c), -1);
    rel_angle(f, &x, 0);
    if (ang) figure_add(f, &y, R_BISECTOR, PTS(b.a, b.b, b.c, b.d), PREM(c, x));
    else figure_add(f, &x, R_RATIO, PTS(b.a, b.b, b.c, b.d), PREM(c, y));
  }
}

/* ---------- ratios on lines ---------- */

/* AB : BC = PQ : QR on two lines gives AB : AC = PQ : PR */
static void add_split(figure *f, const uint8_t *t, const uint8_t *u, int a, int b, int c) {
  rel r = rel_ratio(t[a], t[b], t[a], t[c], u[a], u[b], u[a], u[c]);
  figure_add(f, &r, R_SPLIT, PTS(t[a], t[b], t[c], u[a], u[b], u[c]),
             PREM(coll(f, t[a], t[b], t[c]), coll(f, u[a], u[b], u[c]),
                  rel_ratio(t[a], t[b], t[b], t[c], u[a], u[b], u[b], u[c])));
}

static int ratios(const figure *f, const uint8_t *t, const uint8_t *u, int *x, int *y, int *z) {
  const fe am = fe_sub(L(t[0], t[1]), L(u[0], u[1])), mb = fe_sub(L(t[1], t[2]), L(u[1], u[2])),
           ab = fe_sub(L(t[0], t[2]), L(u[0], u[2]));
  *x = am == mb, *y = am == ab, *z = mb == ab;
  return *x + *y + *z;
}

static void rule_split(figure *f) {
  for (int i = 0; i < f->splits.n; i++) {
    const trip2 w = f->splits.v[i];
    int x, y, z;
    const int n = ratios(f, w.t, w.u, &x, &y, &z);
    if (n == 3) DROP(f->splits, i--);
    if (n != 1 || !on_line(f, w.t[0], w.t[1], w.t[2]) || !on_line(f, w.u[0], w.u[1], w.u[2])) continue;
    if (x) add_split(f, w.t, w.u, 0, 1, 2);
    else if (y) add_split(f, w.t, w.u, 1, 0, 2);
    else add_split(f, w.t, w.u, 1, 2, 0);
  }
  for (int i = 0; i < f->shares.n; i++) { /* the same with a rational ratio */
    const share *s = &f->shares.v[i];
    const uint8_t a = s->t[0], m = s->t[1], b = s->t[2];
    if (!on_line(f, a, m, b)) continue;
    rel r[3];
    const int p = s->p, q = s->q, o = p + q;
    if (!rel_scale(&r[0], LOG, a, m, m, b, p * p, q * q) || !rel_scale(&r[1], LOG, a, m, a, b, p * p, o * o) ||
        !rel_scale(&r[2], LOG, m, b, a, b, q * q, o * o))
      continue;
    int k = -1, n = 0;
    for (int j = 0; j < 3; j++)
      if (figure_implies(f, &r[j])) k = j, n++;
    if (n == 0 || n == 3) continue;
    for (int j = 0; j < 3; j++)
      if (j != k) figure_add(f, &r[j], R_SPLIT, PTS(a, m, b), PREM(coll(f, a, m, b), r[k]));
  }
}

static void rule_thales(figure *f) {
  for (int i = 0; i < f->thales.n; i++) {
    const trip2 w = f->thales.v[i];
    const uint8_t *t = w.t, *u = w.u;
    if (!on_line(f, t[0], t[1], t[2]) || !on_line(f, u[0], u[1], u[2])) continue;
    const fe d[3] = {D(t[0], u[0]), D(t[1], u[1]), D(t[2], u[2])};
    const int par[3] = {d[1] == d[2], d[2] == d[0], d[0] == d[1]};
    const int np = par[0] + par[1] + par[2];
    int x, y, z;
    const int nr = ratios(f, t, u, &x, &y, &z);
    if (np == 3 && nr == 3) {
      DROP(f->thales, i--);
      continue;
    }
    const rel ct = coll(f, t[0], t[1], t[2]), cu = coll(f, u[0], u[1], u[2]);
    if (np == 3 && nr == 0) {
      rel r = rel_ratio(t[0], t[1], t[1], t[2], u[0], u[1], u[1], u[2]);
      figure_add(f, &r, R_THALES, PTS(t[0], t[1], t[2], u[0], u[1], u[2]),
                 PREM(ct, cu, rel_parallel(f, t[0], u[0], t[1], u[1]), rel_parallel(f, t[0], u[0], t[2], u[2])));
    } else if (np == 1 && nr == 3) {
      const int c = par[0] ? 0 : par[1] ? 1 : 2, a = (c + 1) % 3, b = (c + 2) % 3;
      rel r = rel_parallel(f, t[c], u[c], t[a], u[a]);
      figure_add(f, &r, R_PARALLEL, PTS(t[a], t[b], t[c], u[a], u[b], u[c]),
                 PREM(ct, cu, rel_parallel(f, t[a], u[a], t[b], u[b]),
                      rel_ratio(t[a], t[b], t[b], t[c], u[a], u[b], u[b], u[c])));
    }
  }
}

/* ---------- lengths and squares ---------- */

static void rule_between(figure *f) {
  for (int i = 0; i < f->triples.n; i++) {
    triple *t = &f->triples.v[i];
    if (t->ok != 1) continue;
    rel r = rel_new(LEN);
    rel_put(&r, VAR(t->a, t->m), 1);
    rel_put(&r, VAR(t->m, t->b), 1);
    rel_put(&r, VAR(t->a, t->b), -1);
    figure_add(f, &r, R_BETWEEN, PTS(t->a, t->m, t->b), PREM(coll(f, t->a, t->m, t->b)));
    if (!f->recording) t->ok = 2;
  }
}

static void rule_gauge(figure *f) {
  static const int systems[3] = {LOG, LEN, SQR};
  const int ns = f->use & USE_SQUARES ? 3 : 2;
  for (int i = 0; i < f->gauges.n; i++) {
    const gauge g = f->gauges.v[i];
    rel r[3];
    int can[3], has[3], n = 0, m = 0, k = -1;
    for (int j = 0; j < ns; j++) {
      can[j] = rel_scale(&r[j], systems[j], g.a, g.b, g.c, g.d, g.p, g.q);
      has[j] = can[j] && figure_implies(f, &r[j]);
      n += can[j];
      m += has[j];
      if (has[j] && k < 0) k = j;
    }
    if (n == m) DROP(f->gauges, i--);
    if (n == m || !m) continue;
    for (int j = 0; j < ns; j++)
      if (can[j] && !has[j]) figure_add(f, &r[j], R_SCALE, PTS(g.a, g.b, g.c, g.d, g.p, g.q), &r[k], 1);
  }
}

static rel squares(int p, int q, int a, int b) {
  rel r = rel_new(SQR);
  rel_put(&r, VAR(p, a), 1);
  rel_put(&r, VAR(p, b), -1);
  rel_put(&r, VAR(q, a), -1);
  rel_put(&r, VAR(q, b), 1);
  return r;
}

static void rule_cross(figure *f) {
  const fe right = fe_int(90);
  for (int i = 0; i < f->crosses.n; i++) {
    const cross c = f->crosses.v[i];
    const int ang = fe_sub(D(c.p, c.q), D(c.a, c.b)) == (c.s > 0 ? right : fe_neg(right));
    const int len = fe_sub(sq(f, c.p, c.a), sq(f, c.p, c.b)) == fe_sub(sq(f, c.q, c.a), sq(f, c.q, c.b));
    if (ang && len) DROP(f->crosses, i--);
    if (ang == len) continue;
    rel x = rel_perp(f, c.p, c.q, c.a, c.b), y = squares(c.p, c.q, c.a, c.b);
    if (ang) figure_add(f, &y, R_PYTHAGORAS, PTS(c.p, c.q, c.a, c.b), &x, 1);
    else figure_add(f, &x, R_ALTITUDE, PTS(c.p, c.q, c.a, c.b), &y, 1);
  }
}

/* M divides AB as p : q. For every point P,
 * (p + q)^2 PM^2 = q (p + q) PA^2 + p (p + q) PB^2 - p q AB^2. */
static void rule_stewart(figure *f) {
  for (int i = 0; i < f->shares.n; i++) {
    share *s = &f->shares.v[i];
    if (s->upto >= f->n) continue;
    const uint8_t a = s->t[0], m = s->t[1], b = s->t[2];
    const int p = s->p, q = s->q, o = p + q;
    rel k;
    if (!on_line(f, a, m, b) || !rel_scale(&k, LOG, a, m, m, b, p * p, q * q) || !figure_implies(f, &k)) continue;
    for (int x = f->recording ? 0 : s->upto; x < f->n; x++) {
      rel r = rel_new(SQR);
      rel_put(&r, VAR(x, m), o * o);
      rel_put(&r, VAR(x, a), -q * o);
      rel_put(&r, VAR(x, b), -p * o);
      rel_put(&r, VAR(a, b), p * q);
      figure_add(f, &r, R_STEWART, PTS(a, m, b, (uint8_t)x, (uint8_t)p, (uint8_t)q), PREM(coll(f, a, m, b), k));
    }
    if (!f->recording) s->upto = (uint8_t)f->n;
  }
}

/* A power is a segment AB (its square), or a point P on the chord AB of a circle centred at O:
 * PA * PB = +-(PO^2 - OA^2). */
/* M divides AB in the ratio p : q. Squared distances that say so: one relation between MA, MB and
 * AB, whatever its coefficients, or the distance of M to any point X. The values at the random
 * solution betray the coefficients. */
static void rule_place(figure *f) {
  for (int i = 0; i < f->shares.n; i++) {
    const share *s = &f->shares.v[i];
    const uint8_t a = s->t[0], m = s->t[1], b = s->t[2];
    const int p = s->p, q = s->q, o = p + q;
    rel ma, mb;
    if (s->upto || !rel_scale(&ma, SQR, a, m, a, b, p * p, o * o) || !rel_scale(&mb, SQR, m, b, a, b, q * q, o * o))
      continue;
    const fe x = sys_eval(&f->sys[SQR], &ma), y = sys_eval(&f->sys[SQR], &mb);
    if (!x || !y || !on_line(f, a, m, b)) continue;
    int64_t u, v; /* v * ma = u * mb */
    if (fe_to_frac(fe_mul(x, fe_inv(y)), &u, &v) && llabs(u) < 1000 && v < 1000 && v * p + u * q) {
      rel r = rel_new(SQR);
      for (int k = 0; k < ma.n; k++) rel_put(&r, ma.t[k].v, (int)v * ma.t[k].c);
      for (int k = 0; k < mb.n; k++) rel_put(&r, mb.t[k].v, -(int)u * mb.t[k].c);
      figure_add(f, &ma, R_PLACE, PTS(a, m, b), PREM(coll(f, a, m, b), r));
      continue;
    }
    for (int z = 0; z < f->n; z++) {
      if (z == a || z == b || z == m || on_line(f, a, b, z)) continue;
      rel r = rel_new(SQR);
      rel_put(&r, VAR(z, m), o * o);
      rel_put(&r, VAR(z, a), -q * o);
      rel_put(&r, VAR(z, b), -p * o);
      rel_put(&r, VAR(a, b), p * q);
      const double t = f->val[DIR][VAR(z, m)] - f->val[DIR][VAR(a, b)];
      if (!figure_implies(f, &r) || fabs(remainder(t - 90, 180)) < 1e-5) continue; /* two places? */
      figure_add(f, &ma, R_PLACE, PTS(a, m, b, (uint8_t)z), PREM(coll(f, a, m, b), r));
      break;
    }
  }
}

static int power_ready(const figure *f, const uint8_t *i) {
  return i[2] == 255 || (on_line(f, i[0], i[1], i[2]) && L(i[3], i[1]) == L(i[3], i[2]));
}

static void put_power(rel *r, const uint8_t *i, int sign) {
  if (r->sys == SQR) {
    if (i[2] == 255) rel_put(r, VAR(i[0], i[1]), sign);
    else rel_put(r, VAR(i[0], i[3]), sign), rel_put(r, VAR(i[3], i[1]), -sign);
  } else {
    if (i[2] == 255) rel_put(r, VAR(i[0], i[1]), 2 * sign);
    else rel_put(r, VAR(i[0], i[1]), sign), rel_put(r, VAR(i[0], i[2]), sign);
  }
}

static void rule_power(figure *f) {
  for (int k = 0; k < f->powers.n; k++) {
    const power w = f->powers.v[k];
    if (!power_ready(f, w.i) || !power_ready(f, w.j)) continue;
    rel s = rel_new(SQR), l = rel_new(LOG), prem[5];
    put_power(&s, w.i, 1), put_power(&s, w.j, -w.s);
    put_power(&l, w.i, 1), put_power(&l, w.j, -1);
    const int hs = figure_implies(f, &s), hl = figure_implies(f, &l);
    if (hs && hl) DROP(f->powers, k--);
    if (hs == hl) continue;
    int n = 0;
    for (int e = 0; e < 2; e++) {
      const uint8_t *i = e ? w.j : w.i;
      if (i[2] == 255) continue;
      prem[n++] = coll(f, i[0], i[1], i[2]);
      prem[n++] = rel_equal(i[3], i[1], i[3], i[2]);
    }
    prem[n++] = hs ? s : l;
    const uint8_t pt[8] = {w.i[0], w.i[1], w.i[2], w.i[3], w.j[0], w.j[1], w.j[2], w.j[3]};
    figure_add(f, hs ? &l : &s, hs ? R_POWER : R_RADICAL, pt, 8, prem, n);
  }
}

/* ---------- the law of sines ----------
 *
 * In a triangle, log(side) - log sin(opposite angle) is the same for the three sides. Draw a graph
 * whose nodes are the triangles and the classes of equal or supplementary angles, with one edge per
 * corner of a triangle, labelled by the opposite side. The law says that the label is the sum of a
 * potential at the class (log sin) and one at the triangle (log of the circumdiameter). So the
 * alternating sum of labels around every cycle is zero, and that is all the law can say about
 * lengths. A breadth-first search finds the potentials; an edge that disagrees closes a cycle that
 * proves something new. Cycles through two triangles are similar triangles and the angle bisector
 * theorem; through three, Menelaus and Ceva. Two classes with the same potential have the same
 * sine. */

enum { NTRI = MAXP * (MAXP - 1) * (MAXP - 2) / 6, NCLS = 3 * NTRI + 4, NHASH = 1 << 18, NSPECIAL = 4 };
static const int special[NSPECIAL] = {90, 30, 45, 60};

typedef struct {
  int nt, nc, ncomp;
  uint8_t v[NTRI][3];
  int32_t cls[NTRI][3];
  fe opp[NTRI][3];
  fe tpot[NTRI];
  int32_t tcomp[NTRI];
  int8_t tup[NTRI]; /* corner that leads to the parent class */
  fe key[NCLS], cpot[NCLS];
  int32_t ccomp[NCLS], cup[NCLS]; /* edge 3t + e that leads to the parent triangle; -1 at a root */
  int32_t start[NCLS + 1], edge[3 * NTRI];
  int32_t queue[NCLS + NTRI];
  int32_t hash[NHASH];
  int32_t used[NCLS + NTRI + 8];
  int nused;
  int32_t at[MAXP][MAXP][MAXP]; /* class of the angle at i between j and k */
  int32_t order[NCLS];
  double size[NCLS];
  int32_t mark, seen[NCLS], walk[NCLS], next[NCLS]; /* for the shortest path to a class */
  struct { int32_t t; int8_t in, out; int16_t depth; } hop[NCLS];
} sinegraph;

static _Thread_local sinegraph *W; /* one per thread, freed when the thread ends */
static pthread_key_t graph_key;
static pthread_once_t graph_once = PTHREAD_ONCE_INIT;
static void graph_init(void) { pthread_key_create(&graph_key, free); }

typedef struct {
  int t, in, out; /* a triangle entered at one corner and left at another; t < 0: two special angles */
} visit;

static int lookup(sinegraph *w, fe key, const fe *keys, int id) {
  uint32_t h = (uint32_t)((key * 0x9E3779B97F4A7C15ull) >> 46) & (NHASH - 1);
  while (w->hash[h] >= 0 && keys[w->hash[h]] != key) h = (h + 1) & (NHASH - 1);
  if (w->hash[h] < 0 && id >= 0) {
    w->hash[h] = id;
    w->used[w->nused++] = (int32_t)h;
  }
  return w->hash[h];
}

static void clear_hash(sinegraph *w) {
  for (int i = 0; i < w->nused; i++) w->hash[w->used[i]] = -1;
  w->nused = 0;
}

/* the angle at a, up to its supplement */
static fe corner_key(const figure *f, int a, int b, int c) {
  const fe v = fe_sub(D(a, c), D(a, b)), turn = turns(1);
  const fe x = f->val[DIR][VAR(a, c)] > f->val[DIR][VAR(a, b)] ? v : fe_add(v, turn), y = fe_sub(turn, x);
  return x < y ? x : y;
}

static void special_log(rel *r, int angle, int k) { /* twice the logarithm of the sine */
  if (angle == 30) rel_put(r, 0, -2 * k);
  if (angle == 45) rel_put(r, 0, -k);
  if (angle == 60) rel_put(r, 0, -2 * k), rel_put(r, 1, k);
}

static void build(figure *f, sinegraph *w) {
  const int n = f->n;
  w->nt = w->nc = 0;
  for (int i = 0; i < NSPECIAL; i++) {
    const fe k = fe_int(special[i]), s = fe_sub(turns(1), k);
    w->key[w->nc] = k < s ? k : s;
    lookup(w, w->key[w->nc], w->key, w->nc);
    w->size[w->nc++] = special[i];
  }
  for (int k = 2; k < n; k++)
    for (int j = 1; j < k; j++)
      for (int i = 0; i < j; i++) {
        if (!figure_turn(f, i, j, k)) continue;
        const int t = w->nt++;
        const int p[3] = {i, j, k};
        for (int e = 0; e < 3; e++) {
          const int a = p[e], b = p[(e + 1) % 3], c = p[(e + 2) % 3];
          w->v[t][e] = (uint8_t)a;
          w->opp[t][e] = L(b, c);
          w->key[w->nc] = corner_key(f, a, b, c);
          const int id = lookup(w, w->key[w->nc], w->key, w->nc);
          if (id == w->nc) {
            const double x = fabs(f->val[DIR][VAR(a, c)] - f->val[DIR][VAR(a, b)]);
            w->size[w->nc++] = x < 90 ? x : 180 - x;
          }
          w->cls[t][e] = w->at[a][b][c] = w->at[a][c][b] = id;
        }
      }
  clear_hash(w);
  memset(w->start, 0, (size_t)(w->nc + 1) * sizeof(int32_t));
  for (int t = 0; t < w->nt; t++)
    for (int e = 0; e < 3; e++) w->start[w->cls[t][e] + 1]++;
  for (int c = 0; c < w->nc; c++) w->start[c + 1] += w->start[c];
  for (int t = w->nt - 1; t >= 0; t--)
    for (int e = 2; e >= 0; e--) w->edge[--w->start[w->cls[t][e] + 1]] = 3 * t + e;
  /* start[c + 1] is now the beginning of class c */
  memmove(w->start, w->start + 1, (size_t)w->nc * sizeof(int32_t));
  w->start[w->nc] = 3 * w->nt;
}

/* Corners passed on the way from a class to the root of its component. */
static int climb(const sinegraph *w, int c, visit *out, int max) {
  int n = 0;
  while (w->cup[c] >= 0) {
    const int t = w->cup[c] / 3;
    if (n == max) return -1;
    out[n++] = (visit){t, w->cup[c] % 3, w->tup[t]};
    c = w->cls[t][w->tup[t]];
  }
  return n;
}

static int root(const sinegraph *w, int c) {
  while (w->cup[c] >= 0) {
    const int t = w->cup[c] / 3;
    c = w->cls[t][w->tup[t]];
  }
  return c;
}

/* The path from class a to class b along the tree. Returns its length, or -1 if it is too long. */
static int tree_path(const sinegraph *w, int a, int b, visit *out, int max) {
  visit x[32], y[32];
  int m = climb(w, a, x, 32), n = climb(w, b, y, 32);
  if (m < 0 || n < 0) return -1;
  const int ra = root(w, a), rb = root(w, b);
  int k = 0, common = -1;
  if (ra == rb) {
    while (m > 0 && n > 0 && x[m - 1].t == y[n - 1].t) {
      common = x[m - 1].t;
      if (x[m - 1].in == y[n - 1].in) {
        m--, n--;
        common = -1;
      } else {
        break;
      }
    }
  }
  if (common >= 0) { /* the paths meet in a triangle */
    if (m + n - 1 > max) return -1;
    for (int i = 0; i < m - 1; i++) out[k++] = x[i];
    out[k++] = (visit){common, x[m - 1].in, y[n - 1].in};
    n--;
  } else {
    if (m + n + 1 > max) return -1;
    for (int i = 0; i < m; i++) out[k++] = x[i];
    if (ra != rb) out[k++] = (visit){-1, special[ra], special[rb]};
  }
  for (int i = n - 1; i >= 0; i--) out[k++] = (visit){y[i].t, y[i].out, y[i].in};
  return k;
}

static int agrees(const sinegraph *w, int t, int e) {
  return fe_add(w->tpot[t], w->cpot[w->cls[t][e]]) == w->opp[t][e];
}

static void hop_to(sinegraph *w, int c, int x, int t, int in, int out, int *tail) {
  if (w->seen[c] == w->mark) return;
  w->seen[c] = w->mark;
  w->next[c] = x;
  w->hop[c].t = t;
  w->hop[c].in = (int8_t)in;
  w->hop[c].out = (int8_t)out;
  w->hop[c].depth = (int16_t)(w->hop[x].depth + 1);
  w->walk[(*tail)++] = c;
}

/* The shortest path from class a to class b along edges that agree with the potentials. */
static int short_path(sinegraph *w, int a, int b, visit *out, int max) {
  int head = 0, tail = 0, n = 0;
  w->seen[b] = ++w->mark;
  w->hop[b].depth = 0;
  w->walk[tail++] = b;
  while (head < tail && w->seen[a] != w->mark) { /* backwards from b, to read it forwards */
    const int x = w->walk[head++];
    if (w->hop[x].depth == max) return -1;
    for (int c = 0; c < NSPECIAL && x < NSPECIAL; c++) hop_to(w, c, x, -1, special[c], special[x], &tail);
    for (int i = w->start[x]; i < w->start[x + 1]; i++) {
      const int t = w->edge[i] / 3, e = w->edge[i] % 3;
      if (w->tcomp[t] != w->ccomp[x] || !agrees(w, t, e)) continue;
      for (int g = 0; g < 3; g++)
        if (g != e && w->ccomp[w->cls[t][g]] == w->ccomp[x] && agrees(w, t, g))
          hop_to(w, w->cls[t][g], x, t, g, e, &tail);
    }
  }
  if (w->seen[a] != w->mark) return -1;
  for (int c = a; c != b; c = w->next[c]) out[n++] = (visit){w->hop[c].t, w->hop[c].in, w->hop[c].out};
  return n;
}

/* A path of corners from class a to class b; the shortest one if it is going to be written down.
 * Whether there is one of `max` corners must not depend on the tree, which changes when points are
 * added: a larger figure has to prove at least as much. */
static int path(const figure *f, sinegraph *w, int a, int b, visit *out, int max) {
  const int n = f->recording ? -1 : tree_path(w, a, b, out, max);
  return n > 0 ? n : short_path(w, a, b, out, max);
}

/* sum of log sin(in) - log sin(out) along the path, doubled if it needs halves */
static void put_path(const sinegraph *w, rel *r, const visit *p, int n, int sign, int k) {
  for (int i = 0; i < n; i++) {
    if (p[i].t < 0) {
      special_log(r, p[i].in, sign * k / 2);
      special_log(r, p[i].out, -sign * k / 2);
      continue;
    }
    const uint8_t *v = w->v[p[i].t];
    const int c = 3 - p[i].in - p[i].out;
    rel_put(r, VAR(v[p[i].out], v[c]), sign * k);
    rel_put(r, VAR(v[p[i].in], v[c]), -sign * k);
  }
}

static int has_special(const visit *p, int n) {
  for (int i = 0; i < n; i++)
    if (p[i].t < 0) return 1;
  return 0;
}

static int put_points(const sinegraph *w, uint8_t *pt, const visit *p, int n) {
  int k = 0;
  for (int i = 0; i < n; i++) {
    if (p[i].t < 0) {
      pt[k++] = 255, pt[k++] = (uint8_t)p[i].in, pt[k++] = (uint8_t)p[i].out;
      continue;
    }
    const uint8_t *v = w->v[p[i].t];
    pt[k++] = v[p[i].in], pt[k++] = v[p[i].out], pt[k++] = v[3 - p[i].in - p[i].out];
  }
  return k;
}

/* Two corners in the same class: the angles are equal or supplementary. A corner is a triangle and
 * a vertex; (-1, angle) is a constant. With `known`, the relation must already follow. */
static int same_angle(const figure *f, const sinegraph *w, int t, int e, int u, int g, int known, rel *r) {
  if (t < 0 && u < 0) return 0;
  if (t < 0) return same_angle(f, w, u, g, t, e, known, r);
  const uint8_t *a = w->v[t];
  if (u < 0) {
    for (int s = 0; s < 2; s++) {
      *r = rel_new(DIR);
      rel_put(r, VAR(a[e], a[(e + 2) % 3]), 1);
      rel_put(r, VAR(a[e], a[(e + 1) % 3]), -1);
      if (rel_angle(f, r, s ? -g : g) && (!known || figure_implies(f, r))) return 1;
    }
    return 0;
  }
  const uint8_t *b = w->v[u];
  for (int s = 0; s < 2; s++) {
    *r = rel_corner(f, a[e], a[(e + 1) % 3], a[(e + 2) % 3], b[g], b[(g + 1) % 3], b[(g + 2) % 3], s ? -1 : 1);
    if (rel_error(f, r) < 1e-4 && (!known || figure_implies(f, r))) return 1;
  }
  return 0;
}

/* premises: consecutive corners of a path are in the same class */
static int put_links(const figure *f, const sinegraph *w, const visit *p, int n, int closed, rel *prem) {
  int k = 0;
  for (int i = 0; i + 1 < n + closed; i++) {
    const visit *a = &p[i], *b = &p[(i + 1) % n];
    if (a->t == b->t && a->out == b->in) continue;
    if (same_angle(f, w, a->t, a->out, b->t, b->in, 1, &prem[k]) && prem[k].n) k++;
  }
  return k;
}

enum { MAXPATH = 12 }; /* a relation has at most MAXT = 2 * MAXPATH + NCONST terms */

/* The edge from class c to corner e of triangle t closes a cycle with a nonzero sum. */
static void add_cycle(figure *f, sinegraph *w, int c, int t, int e) {
  visit p[MAXPATH + 1];
  p[0] = (visit){t, e, w->tup[t]};
  const int n = path(f, w, w->cls[t][w->tup[t]], c, p + 1, MAXPATH);
  if (n < 1) return;
  rel r = rel_new(LOG), prem[MAXPATH + 1];
  uint8_t pt[MAXPT];
  put_path(w, &r, p, n + 1, 1, has_special(p, n + 1) ? 2 : 1);
  if (!f->recording) {
    figure_add(f, &r, R_SINES, NULL, 0, NULL, 0);
    return;
  }
  const int np = put_points(w, pt, p, n + 1), nl = put_links(f, w, p, n + 1, 1, prem);
  figure_add(f, &r, R_SINES, pt, np, prem, nl);
}

/* Classes a and b have the same sine, so the angles are equal or supplementary, and the diagram
 * tells which. It does not if they are right angles: then one of them must be known to be right. */
static void add_arcsine(figure *f, sinegraph *w, int a, int b) {
  visit p[MAXPATH];
  const int right = fabs(w->size[b] - 90) < 1e-4;
  if (right && b >= NSPECIAL) return;
  const int n = path(f, w, a, b, p, MAXPATH);
  if (n < 1) return;
  rel r;
  if (!same_angle(f, w, p[0].t, p[0].in, p[n - 1].t, p[n - 1].out, 0, &r)) return;
  if (!f->recording) {
    figure_add(f, &r, R_ARCSINE, NULL, 0, NULL, 0);
    return;
  }
  rel prem[MAXPATH + 1];
  uint8_t pt[MAXPT];
  int nl = put_links(f, w, p, n, 0, prem);
  if (right && p[n - 1].t >= 0) nl += same_angle(f, w, p[n - 1].t, p[n - 1].out, -1, 90, 1, &prem[nl]);
  prem[nl] = rel_new(LOG);
  put_path(w, &prem[nl++], p, n, 1, has_special(p, n) ? 2 : 1);
  figure_add(f, &r, R_ARCSINE, pt, put_points(w, pt, p, n), prem, nl);
}

static void rule_sines(figure *f) {
  if (!W) {
    W = malloc(sizeof *W);
    memset(W->hash, 0xff, sizeof W->hash);
    memset(W->seen, 0, sizeof W->seen);
    W->mark = W->nused = 0;
    pthread_once(&graph_once, graph_init);
    pthread_setspecific(graph_key, W);
  }
  sinegraph *w = W;
  build(f, w);
  memset(w->tcomp, 0xff, (size_t)w->nt * sizeof(int32_t));
  memset(w->ccomp, 0xff, (size_t)w->nc * sizeof(int32_t));
  int head = 0, tail = 0, comp = 0;
  const fe half = fe_inv(2), l2 = f->sys[LOG].x[0], l3 = f->sys[LOG].x[1];
  const fe pot[NSPECIAL] = {0, fe_neg(l2), fe_neg(fe_mul(half, l2)), fe_sub(fe_mul(half, l3), l2)};
  for (int c = 0; c < NSPECIAL; c++) {
    w->cpot[c] = pot[c];
    w->ccomp[c] = 0;
    w->cup[c] = -1;
    w->queue[tail++] = c;
  }
  for (int next = NSPECIAL;;) {
    while (head < tail) {
      const int x = w->queue[head++];
      if (x < w->nc) {
        for (int i = w->start[x]; i < w->start[x + 1]; i++) {
          const int t = w->edge[i] / 3, e = w->edge[i] % 3;
          if (w->tcomp[t] < 0) {
            w->tcomp[t] = comp;
            w->tpot[t] = fe_sub(w->opp[t][e], w->cpot[x]);
            w->tup[t] = (int8_t)e;
            w->queue[tail++] = w->nc + t;
          } else if (fe_add(w->tpot[t], w->cpot[x]) != w->opp[t][e]) {
            add_cycle(f, w, x, t, e);
          }
        }
      } else {
        const int t = x - w->nc;
        for (int e = 0; e < 3; e++) {
          const int c = w->cls[t][e];
          if (w->ccomp[c] >= 0) continue;
          w->ccomp[c] = comp;
          w->cpot[c] = fe_sub(w->opp[t][e], w->tpot[t]);
          w->cup[c] = 3 * t + e;
          w->queue[tail++] = c;
        }
      }
    }
    while (next < w->nc && (w->ccomp[next] >= 0 || w->start[next + 1] - w->start[next] < 2)) next++;
    if (next == w->nc) break;
    comp++;
    w->ccomp[next] = comp;
    w->cpot[next] = 0;
    w->cup[next] = -1;
    w->queue[tail++] = next;
  }
  w->ncomp = comp + 1;
  /* classes of one component with equal potentials */
  for (int c = 0; c < w->nc; c++) {
    if (w->ccomp[c] < 0) continue;
    w->key[c] = fe_add(w->cpot[c], fe_mul(fe_int(w->ccomp[c]), 0x123456789ABCDEFull));
    const int d = lookup(w, w->key[c], w->key, c);
    if (d != c && w->ccomp[d] == w->ccomp[c]) add_arcsine(f, w, c, d);
  }
  clear_hash(w);
}

/* Two equal angles, cut in the same ratio of sines, are cut at the same place: if APB = A'P'B' and
 * sin APX : sin XPB = sin A'P'X' : sin X'P'B', then APX = A'P'X'. With both angles at one vertex
 * this is Ceva's theorem and its relatives, such as isogonal conjugates. */

typedef struct {
  uint8_t p, y, z;
} angle;

/* the angle a, which is in the class of corner e of triangle t, up to supplement */
static int tie(const figure *f, const sinegraph *w, int t, int e, angle a, rel *r) {
  for (int s = 1; s >= -1; s -= 2) {
    if (t < 0) {
      *r = rel_new(DIR);
      rel_put(r, VAR(a.p, a.z), 1);
      rel_put(r, VAR(a.p, a.y), -1);
      if (rel_angle(f, r, s * e) && figure_implies(f, r)) return 1;
      continue;
    }
    const uint8_t *v = w->v[t];
    *r = rel_corner(f, a.p, a.y, a.z, v[e], v[(e + 1) % 3], v[(e + 2) % 3], s);
    if (rel_error(f, r) < 1e-4 && figure_implies(f, r)) return r->n > 0;
  }
  return 0;
}

static int cut_alike(figure *f, sinegraph *w, int p, int a, int x, int b, int q, int c, int y, int d) {
  const int k[4] = {w->at[p][a][x], w->at[p][x][b], w->at[q][c][y], w->at[q][y][d]};
  for (int i = 0; i < 4; i++)
    if (w->ccomp[k[i]] < 0) return 0;
  if (fe_add(w->cpot[k[0]], w->cpot[k[3]]) != fe_add(w->cpot[k[1]], w->cpot[k[2]])) return 0;
  const int across = w->ccomp[k[0]] != w->ccomp[k[1]]; /* which classes are joined by paths */
  const int from[2] = {0, across ? 1 : 2}, to[2] = {across ? 2 : 1, 3};
  if (w->ccomp[k[from[0]]] != w->ccomp[k[to[0]]] || w->ccomp[k[from[1]]] != w->ccomp[k[to[1]]]) return 0;
  rel r, whole_;
  int sign = 0;
  for (int s = 1; s >= -1 && !sign; s -= 2) {
    whole_ = rel_corner(f, p, a, b, q, c, d, s);
    r = rel_corner(f, p, a, x, q, c, y, s);
    if (rel_error(f, &whole_) < 1e-4 && figure_implies(f, &whole_) && rel_error(f, &r) < 1e-4) sign = s;
  }
  if (!sign || figure_implies(f, &r)) return 0;
  visit path_[2][MAXPATH];
  int n[2];
  for (int i = 0; i < 2; i++) {
    n[i] = path(f, w, k[from[i]], k[to[i]], path_[i], MAXPATH - 1);
    if (n[i] < 1) return 0;
  }
  if (n[0] + n[1] > MAXPATH) { /* the tree may take the long way round */
    for (int i = 0; i < 2; i++) n[i] = short_path(w, k[from[i]], k[to[i]], path_[i], MAXPATH - 1);
    if (n[0] + n[1] > MAXPATH) return 0;
  }
  if (!f->recording) return figure_add(f, &r, R_CEVA, NULL, 0, NULL, 0);

  const angle part[4] = {{(uint8_t)p, (uint8_t)a, (uint8_t)x}, {(uint8_t)p, (uint8_t)x, (uint8_t)b},
                         {(uint8_t)q, (uint8_t)c, (uint8_t)y}, {(uint8_t)q, (uint8_t)y, (uint8_t)d}};
  uint8_t pt[MAXPT] = {(uint8_t)p, (uint8_t)a, (uint8_t)x, (uint8_t)b, (uint8_t)q, (uint8_t)c, (uint8_t)y, (uint8_t)d, (uint8_t)n[0]};
  rel prem[2 * MAXPATH + 8], length = rel_new(LOG);
  int nprem = 0, npt = 9;
  if (whole_.n) prem[nprem++] = whole_;
  const int twice = has_special(path_[0], n[0]) || has_special(path_[1], n[1]) ? 2 : 1;
  for (int i = 0; i < 2; i++) {
    const visit *v = path_[i], *end = &v[n[i] - 1];
    if (tie(f, w, v->t, v->in, part[from[i]], &prem[nprem])) nprem++;
    nprem += put_links(f, w, v, n[i], 0, prem + nprem);
    if (tie(f, w, end->t, end->out, part[to[i]], &prem[nprem])) nprem++;
    npt += put_points(w, pt + npt, v, n[i]);
    put_path(w, &length, v, n[i], i ? -1 : 1, twice);
  }
  if (length.n) prem[nprem++] = length;
  return figure_add(f, &r, R_CEVA, pt, npt, prem, nprem);
}

static _Thread_local const double *size_of;
static int by_size(const void *a, const void *b) {
  const double x = size_of[*(const int32_t *)a], y = size_of[*(const int32_t *)b];
  return x != y ? (x > y) - (x < y) : *(const int32_t *)a - *(const int32_t *)b;
}

/* One corner per pair of rays: larger triangles on the same rays say the same thing. */
static int rays(const figure *f, const sinegraph *w, int c, angle *out, int max) {
  int n = 0;
  for (int i = w->start[c]; i < w->start[c + 1] && n < max; i++) {
    const uint8_t *v = w->v[w->edge[i] / 3];
    const int e = w->edge[i] % 3;
    const angle a = {v[e], v[(e + 1) % 3], v[(e + 2) % 3]};
    int seen = 0;
    for (int j = 0; j < n && !seen; j++)
      seen = out[j].p == a.p && ((D(a.p, a.y) == D(a.p, out[j].y) && D(a.p, a.z) == D(a.p, out[j].z)) ||
                                 (D(a.p, a.y) == D(a.p, out[j].z) && D(a.p, a.z) == D(a.p, out[j].y)));
    if (!seen) out[n++] = a;
  }
  return n;
}

/* Classes that look equal on the diagram, but are not known to be. Uses the graph and the
 * potentials of the last search, so it runs when nothing else applies. */
static void rule_ceva(figure *f) {
  sinegraph *w = W;
  enum { NRAY = 12 };
  int m = 0;
  for (int c = NSPECIAL; c < w->nc; c++)
    if (w->ccomp[c] >= 0) w->order[m++] = c;
  size_of = w->size;
  qsort(w->order, (size_t)m, sizeof(int32_t), by_size);
  for (int i = 0; i < m; i++)
    for (int j = i + 1; j < m && w->size[w->order[j]] - w->size[w->order[i]] < 1e-5; j++) {
      angle s[NRAY], t[NRAY];
      const int ns = rays(f, w, w->order[i], s, NRAY), nt = rays(f, w, w->order[j], t, NRAY);
      int done = 0;
      for (int k = 0; k < ns * nt * 4 && !done; k++) {
        angle a = s[k / 4 / nt], c = t[k / 4 % nt];
        if (k & 1) a = (angle){a.p, a.z, a.y};
        if (k & 2) c = (angle){c.p, c.z, c.y};
        /* y is the common side, z the cut; look for the other sides */
        for (int b = 0; b < f->n && !done; b++) {
          if (b == a.p || !figure_turn(f, a.p, a.y, b) || !figure_turn(f, a.p, a.z, b)) continue;
          const int whole_ = w->at[a.p][a.y][b];
          for (int d = 0; d < f->n && !done; d++) {
            if (w->at[c.p][c.y][d] != whole_ || d == c.p || !figure_turn(f, c.p, c.y, d) || !figure_turn(f, c.p, c.z, d))
              continue;
            done = cut_alike(f, w, a.p, a.y, a.z, b, c.p, c.y, c.z, d);
          }
        }
      }
    }
}

/* ---------- one place, two names ----------
 *
 * X and K are at the same place on the diagram. If both lie on a line through A, or on a circle
 * around A, and the same for B, they are the same point, because the two curves cross there. Curves
 * that touch need more care: that they touch must be known. */
static void rule_same(figure *f) {
  for (int k = 1; k < f->n; k++) {
    if (f->loc[k] == k) continue;
    for (int x = 0; x < k; x++) {
      if (f->loc[x] != f->loc[k]) continue;
      int news = 0;
      for (int i = 0; i < f->n && !news; i++)
        news = f->loc[i] != f->loc[k] && (D(i, x) != D(i, k) || L(i, x) != L(i, k) || X(LEN, i, x) != X(LEN, i, k) || X(SQR, i, x) != X(SQR, i, k));
      if (!news) continue;
      rel prem[3];
      int found = 0, how = 0, a = 0, b = 0;
      for (b = 0; b < f->n && !found; b++)
        for (a = 0; a <= b && !found; a++) {
          if (f->loc[a] == f->loc[k] || f->loc[b] == f->loc[k]) continue;
          for (how = 0; how < 4 && !found; how++) { /* bit 0: line through a; bit 1: line through b */
            const int la = how & 1, lb = how >> 1;
            if (a == b && how != 1) continue;
            if ((la ? D(a, x) != D(a, k) : L(a, x) != L(a, k)) || (lb ? D(b, x) != D(b, k) : L(b, x) != L(b, k))) continue;
            int np = 2;
            prem[0] = la ? rel_parallel(f, a, x, a, k) : rel_equal(a, x, a, k);
            prem[1] = lb ? rel_parallel(f, b, x, b, k) : rel_equal(b, x, b, k);
            if (a != b) {
              /* do the curves touch? */
              const double t = fabs(remainder(f->val[DIR][VAR(a, k)] - f->val[DIR][VAR(b, k)] - (la != lb ? 90 : 0), 180));
              if (t < 1e-5) {
                prem[2] = la != lb ? rel_perp(f, a, k, b, k) : rel_parallel(f, a, k, b, k);
                if (la && lb) continue; /* one line */
                if (!figure_implies(f, &prem[2])) continue;
                np = 3;
              }
            }
            found = np;
          }
        }
      if (!found) continue;
      a--, b--, how--;
      for (int i = 0; i < f->n; i++) {
        if (f->loc[i] == f->loc[k]) continue;
        for (int s = 0; s < NSYS; s++) {
          rel r = rel_new(s);
          rel_put(&r, VAR(i, x), 1);
          rel_put(&r, VAR(i, k), -1);
          figure_add(f, &r, R_SAME, PTS((uint8_t)x, (uint8_t)k, (uint8_t)a, (uint8_t)b, (uint8_t)i, (uint8_t)how), prem, found);
        }
      }
    }
  }
}

/* ---------- closure ---------- */

static void apply_level(figure *f) {
  for (int i = f->steps.n - 1; i >= 0 && f->steps.v[i].level == f->level; i--) {
    const rel *r = &f->steps.v[i].concl;
    const fe v = sys_eval(&f->sys[r->sys], r);
    if (v) sys_add(&f->sys[r->sys], r, v);
  }
  f->level++;
}

/* What the facts say without any theorem: a line has one direction, parts add up, and equal
 * lengths are equal in every system. */
void figure_tidy(figure *f) {
  for (long before = -1; before != f->added;) {
    before = f->added;
    rule_line(f);
    rule_split(f);
    rule_between(f);
    rule_gauge(f);
  }
}

/* Apply the rules until the goal follows (returns 1) or nothing new does (returns 0). */
int figure_close(figure *f, const fact *goal, int max_rounds) {
  if (f->recording) apply_level(f);
  for (int round = 0; round < max_rounds; round++) {
    if (goal && figure_knows(f, goal)) return 1;
    const long before = f->added;
    rule_line(f);
    rule_circle(f);
    rule_vee(f);
    rule_hub(f);
    rule_kite(f);
    rule_twin(f);
    rule_bisect(f);
    rule_split(f);
    rule_thales(f);
    rule_between(f);
    rule_gauge(f);
    if (f->use & USE_SQUARES) {
      rule_cross(f);
      rule_stewart(f);
      rule_place(f);
      rule_power(f);
    }
    if (f->phantoms) rule_same(f);
    if (f->use & USE_SINES) rule_sines(f);
    if (f->added == before && (f->use & USE_SINES)) rule_ceva(f);
    if (f->recording) apply_level(f);
    if (f->added == before) break;
  }
  return goal && figure_knows(f, goal);
}
