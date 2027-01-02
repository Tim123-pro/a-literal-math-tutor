/* A figure: its diagram, the candidate facts read off the diagram, and the four systems. */
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "porism.h"

#define EPS 1e-7
#define DEG (180 / 3.14159265358979323846)

int16_t pair_var[MAXP][MAXP];

void porism_init(void) {
  for (int j = 0; j < MAXP; j++) {
    pair_var[j][j] = -1;
    for (int i = 0; i < j; i++)
      pair_var[i][j] = pair_var[j][i] = (int16_t)(NCONST + j * (j - 1) / 2 + i);
  }
}

static int nvars(int points) { return NCONST + points * (points - 1) / 2; }

#define PUSH(list, ...)                                                          \
  do {                                                                           \
    if ((list).n == (list).cap) {                                                \
      (list).cap = (list).cap ? 2 * (list).cap : 64;                             \
      (list).v = realloc((list).v, (size_t)(list).cap * sizeof *(list).v);       \
    }                                                                            \
    (list).v[(list).n++] = __VA_ARGS__;                                          \
  } while (0)

#define COPY(dst, src)                                                           \
  do {                                                                           \
    (dst).n = (src).n;                                                           \
    (dst).cap = (src).n + 64;                                                    \
    (dst).v = malloc((size_t)(dst).cap * sizeof *(dst).v);                       \
    if ((src).n) memcpy((dst).v, (src).v, (size_t)(src).n * sizeof *(dst).v);    \
  } while (0)

#define EACH_LIST(DO) \
  DO(triples) DO(quads) DO(vees) DO(hubs) DO(kites) DO(crosses) DO(shapes) DO(twins) \
  DO(bisects) DO(thales) DO(splits) DO(gauges) DO(shares) DO(powers)

figure *figure_new(int cap, int use, uint64_t seed) {
  figure *f = calloc(1, sizeof *f);
  f->cap = cap;
  f->use = use;
  f->rng = seed * 0x9E3779B97F4A7C15ull + 0x5DEECE66Dull;
  for (int s = 0; s < NSYS; s++) {
    sys_init(&f->sys[s], nvars(cap));
    f->val[s] = calloc((size_t)nvars(cap), sizeof(double));
    /* constants: unknowns only in LOG, where they are the logarithms of four primes */
    for (int v = 0; v < NCONST; v++) f->sys[s].x[v] = 0;
    f->sys[s].nv = NCONST;
  }
  f->sys[DIR].x[0] = 1; /* one degree */
  f->val[DIR][0] = 1;
  f->sys[LOG].nv = 0;
  sys_grow(&f->sys[LOG], NCONST, &f->rng);
  static const double prime[NCONST] = {2, 3, 5, 7};
  for (int v = 0; v < NCONST; v++) f->val[LOG][v] = log(prime[v]);
  return f;
}

void figure_free(figure *f) {
  if (!f) return;
  for (int s = 0; s < NSYS; s++) {
    sys_free(&f->sys[s]);
    free(f->val[s]);
  }
#define FREE(list) free(f->list.v);
  EACH_LIST(FREE)
#undef FREE
  for (int i = 0; i < f->steps.n; i++) free(f->steps.v[i].prem);
  free(f->steps.v);
  free(f);
}

/* The copy forgets how things were proved: it is meant for searching. */
figure *figure_copy(const figure *f, int cap) {
  figure *g = malloc(sizeof *g);
  *g = *f;
  g->cap = cap;
  for (int s = 0; s < NSYS; s++) {
    sys_init(&g->sys[s], nvars(cap));
    sys_copy(&g->sys[s], &f->sys[s]);
    g->val[s] = malloc((size_t)nvars(cap) * sizeof(double));
    memcpy(g->val[s], f->val[s], (size_t)nvars(f->n) * sizeof(double));
  }
#define DUP(list) COPY(g->list, f->list);
  EACH_LIST(DUP)
#undef DUP
  memset(&g->steps, 0, sizeof g->steps);
  g->recording = 0;
  return g;
}

/* ---------- relations ---------- */

rel rel_new(int sys) {
  rel r;
  r.sys = (uint8_t)sys;
  r.n = 0;
  return r;
}

void rel_put(rel *r, int v, int c) {
  if (v < 0 || !c) return;
  for (int i = 0; i < r->n; i++)
    if (r->t[i].v == v) {
      r->t[i].c += c;
      if (!r->t[i].c) r->t[i] = r->t[--r->n];
      return;
    }
  if (r->n == MAXT) abort(); /* callers bound the length */
  r->t[r->n].v = (int16_t)v;
  r->t[r->n++].c = c;
}

static double rel_sum(const figure *f, const rel *r) {
  double s = 0;
  for (int i = 0; i < r->n; i++) s += r->t[i].c * f->val[r->sys][r->t[i].v];
  return s;
}

/* Directions are known modulo 180 degrees. The diagram fixes the integer multiple, so that the
 * system is linear over the rationals and halving an equation is legitimate. */
int rel_angle(const figure *f, rel *r, int degrees) {
  const double s = rel_sum(f, r);
  const double k = round((s - degrees) / 180);
  rel_put(r, 0, -(degrees + 180 * (int)k));
  return fabs(s - degrees - 180 * k) < 1e-4;
}

double rel_error(const figure *f, const rel *r) {
  double s = 0, m = 0;
  for (int i = 0; i < r->n; i++) {
    const double t = r->t[i].c * f->val[r->sys][r->t[i].v];
    s += t;
    m += fabs(t);
  }
  return r->sys == DIR || r->sys == LOG ? fabs(s) : m > 0 ? fabs(s) / m : 0;
}

#define VAR(i, j) pair_var[i][j]
#define VOID(i, j) (f->loc[i] == f->loc[j])

rel rel_parallel(const figure *f, int a, int b, int c, int d) {
  rel r = rel_new(DIR);
  rel_put(&r, VAR(a, b), 1);
  rel_put(&r, VAR(c, d), -1);
  rel_angle(f, &r, 0);
  return r;
}

rel rel_perp(const figure *f, int a, int b, int c, int d) {
  rel r = rel_new(DIR);
  rel_put(&r, VAR(a, b), 1);
  rel_put(&r, VAR(c, d), -1);
  rel_angle(f, &r, 90);
  return r;
}

rel rel_equal(int a, int b, int c, int d) {
  rel r = rel_new(LOG);
  rel_put(&r, VAR(a, b), 1);
  rel_put(&r, VAR(c, d), -1);
  return r;
}

rel rel_ratio(int a, int b, int c, int d, int e, int g, int h, int i) {
  rel r = rel_new(LOG);
  rel_put(&r, VAR(a, b), 1);
  rel_put(&r, VAR(c, d), -1);
  rel_put(&r, VAR(e, g), -1);
  rel_put(&r, VAR(h, i), 1);
  return r;
}

rel rel_corner(const figure *f, int a, int b, int c, int p, int q, int s, int sign) {
  rel r = rel_new(DIR);
  rel_put(&r, VAR(a, c), 1);
  rel_put(&r, VAR(a, b), -1);
  rel_put(&r, VAR(p, s), -sign);
  rel_put(&r, VAR(p, q), sign);
  rel_angle(f, &r, 0);
  return r;
}

/* The statement AB^2 : CD^2 = p : q in one of the length systems. LEN can only say it when p and q
 * are squares. */
int rel_scale(rel *r, int sys, int a, int b, int c, int d, int p, int q) {
  static const int prime[NCONST] = {2, 3, 5, 7};
  *r = rel_new(sys);
  if (sys == LOG) {
    int e[NCONST] = {0}, all_even = 1;
    for (int i = 0; i < NCONST; i++) {
      while (p % prime[i] == 0) p /= prime[i], e[i]--;
      while (q % prime[i] == 0) q /= prime[i], e[i]++;
      all_even &= e[i] % 2 == 0;
    }
    if (p != 1 || q != 1) return 0;
    const int k = all_even ? 1 : 2;
    rel_put(r, VAR(a, b), k);
    rel_put(r, VAR(c, d), -k);
    for (int i = 0; i < NCONST; i++) rel_put(r, i, all_even ? e[i] / 2 : e[i]);
    return 1;
  }
  if (sys == LEN) {
    int sp = (int)lround(sqrt(p)), sq = (int)lround(sqrt(q));
    if (sp * sp != p || sq * sq != q) return 0;
    p = sp, q = sq;
  }
  rel_put(r, VAR(a, b), q);
  rel_put(r, VAR(c, d), -p);
  return 1;
}

int figure_implies(const figure *f, const rel *r) { return sys_eval(&f->sys[r->sys], r) == 0; }

int figure_add(figure *f, const rel *r, int rule, const uint8_t *pt, int npt, const rel *prem,
               int nprem) {
  const fe value = sys_eval(&f->sys[r->sys], r);
  if (!value) return 0;
  if (!(rel_error(f, r) <= 1e-5)) {
    f->bad++;
    return 0;
  }
  if (f->recording) {
    step s;
    memset(&s, 0, sizeof s);
    s.concl = *r;
    s.rule = (uint8_t)rule;
    s.npt = (uint8_t)npt;
    if (npt) memcpy(s.pt, pt, (size_t)npt);
    s.nprem = (uint8_t)nprem;
    s.prem = malloc((size_t)(nprem ? nprem : 1) * sizeof(rel));
    if (nprem) memcpy(s.prem, prem, (size_t)nprem * sizeof(rel));
    s.level = f->level;
    PUSH(f->steps, s);
  } else {
    sys_add(&f->sys[r->sys], r, value);
  }
  f->added++;
  return 1;
}

/* ---------- reading the diagram ---------- */

static double flatness(const figure *f, int i, int j, int k) {
  const double ax = f->pt[j].x - f->pt[i].x, ay = f->pt[j].y - f->pt[i].y;
  const double bx = f->pt[k].x - f->pt[i].x, by = f->pt[k].y - f->pt[i].y;
  const double c = ax * by - ay * bx, m = fabs(ax * by) + fabs(ay * bx);
  return m > 0 ? c / m : 0;
}

int figure_turn(const figure *f, int i, int j, int k) {
  const double c = flatness(f, i, j, k);
  return fabs(c) <= EPS ? 0 : c > 0 ? 1 : -1;
}

static double dirv(const figure *f, int i, int j) { return f->val[DIR][VAR(i, j)]; }
static double lenv(const figure *f, int i, int j) { return f->val[LEN][VAR(i, j)]; }
static int same(double a, double b) { return fabs(a - b) <= EPS * (fabs(a) + fabs(b)); }
static int whole(double x, int8_t *k) { /* x is a multiple of 180 */
  const double r = round(x / 180);
  *k = (int8_t)r;
  return fabs(x - 180 * r) < 1e-5;
}

static int by_smin(const void *a, const void *b) {
  const double x = ((const shape *)a)->smin, y = ((const shape *)b)->smin;
  return (x > y) - (x < y);
}

static shape shape_of(const figure *f, int i, int j, int k) {
  const int p[3] = {i, j, k};
  double a[3];
  for (int e = 0; e < 3; e++) {
    double x = dirv(f, p[e], p[(e + 2) % 3]) - dirv(f, p[e], p[(e + 1) % 3]);
    if (x < 0) x += 180;
    a[e] = x;
  }
  if (figure_turn(f, i, j, k) < 0)
    for (int e = 0; e < 3; e++) a[e] = 180 - a[e];
  int o[3] = {0, 1, 2};
  for (int e = 0; e < 2; e++)
    for (int g = 0; g < 2 - e; g++)
      if (a[o[g]] > a[o[g + 1]]) {
        int t = o[g];
        o[g] = o[g + 1];
        o[g + 1] = t;
      }
  return (shape){a[o[0]], a[o[1]], {(uint8_t)p[o[0]], (uint8_t)p[o[1]], (uint8_t)p[o[2]]}};
}

static double corner(const figure *f, int a, int b, int c) {
  return dirv(f, a, c) - dirv(f, a, b);
}

static void add_twins(figure *f, const shape *s, const shape *t) {
  static const uint8_t perm[6][3] = {{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}};
  const double sa[3] = {s->smin, s->smid, 180 - s->smin - s->smid};
  const double ta[3] = {t->smin, t->smid, 180 - t->smin - t->smid};
  const int turn = figure_turn(f, s->p[0], s->p[1], s->p[2]);
  for (int i = 0; i < 6; i++) {
    const uint8_t *q = perm[i];
    if (fabs(sa[0] - ta[q[0]]) > 1e-5 || fabs(sa[1] - ta[q[1]]) > 1e-5) continue;
    twin w = {{s->p[0], s->p[1], s->p[2]}, {t->p[q[0]], t->p[q[1]], t->p[q[2]]}, 0, 0, 0};
    w.sign = (int8_t)(turn * figure_turn(f, w.u[0], w.u[1], w.u[2]));
    if (!whole(corner(f, w.t[0], w.t[1], w.t[2]) - w.sign * corner(f, w.u[0], w.u[1], w.u[2]), &w.k0) ||
        !whole(corner(f, w.t[1], w.t[2], w.t[0]) - w.sign * corner(f, w.u[1], w.u[2], w.u[0]), &w.k1))
      continue;
    PUSH(f->twins, w);
  }
}

/* p : q with small p, q close to x; 1 if found */
static int small_ratio(double x, int limit, uint8_t *p, uint8_t *q) {
  for (int d = 1; d <= limit; d++) {
    const double n = x * d, r = round(n);
    if (r > limit) return 0;
    if (r >= 1 && fabs(n - r) < 1e-7 * n) {
      *p = (uint8_t)r;
      *q = (uint8_t)d;
      return 1;
    }
  }
  return 0;
}

typedef struct {
  double w;
  uint8_t p[4];
  int8_t s;
  uint8_t fresh;
} item;

static int by_w(const void *a, const void *b) {
  const double x = ((const item *)a)->w, y = ((const item *)b)->w;
  return (x > y) - (x < y);
}

/* List the candidate facts that involve at least one of the points first..n-1. */
static void scan(figure *f, int first) {
  const int n = f->n;
  const int old_triples = f->triples.n;

  for (int k = first; k < n; k++) /* k is the largest index */
    for (int j = 1; j < k; j++)
      for (int i = 0; i < j; i++) {
        const double flat = fabs(flatness(f, i, j, k));
        if (flat > EPS || VOID(i, j) || VOID(j, k) || VOID(i, k)) {
          f->bad += flat > EPS && flat < 10 * EPS; /* a line or a thin triangle? do not guess */
          continue;
        }
        f->bad += flat > EPS / 100;
        const double ij = lenv(f, i, j), jk = lenv(f, j, k), ik = lenv(f, i, k);
        triple t = {(uint8_t)i, (uint8_t)j, (uint8_t)k, 0};
        if (ij > ik && ij > jk) t = (triple){(uint8_t)i, (uint8_t)k, (uint8_t)j, 0};
        else if (jk > ik && jk > ij) t = (triple){(uint8_t)j, (uint8_t)i, (uint8_t)k, 0};
        PUSH(f->triples, t);
      }

  for (int d = first; d < n; d++)
    for (int c = 2; c < d; c++)
      for (int b = 1; b < c; b++) {
        const double bd = dirv(f, b, d), cd = dirv(f, c, d), bc = dirv(f, b, c);
        for (int a = 0; a < b; a++) {
          const double s2 = dirv(f, a, c) + bd, s3 = dirv(f, a, d) + bc;
          const double x = (s2 - s3) * (1 / 180.0), r = nearbyint(x);
          if (fabs(x - r) > 1e-7) continue;
          if (!figure_turn(f, a, b, c) || !figure_turn(f, a, b, d)) continue;
          const double s1 = dirv(f, a, b) + cd;
          quad q = {(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d, 0, 0};
          if (whole(s1 - s2, &q.k12) && whole(s1 - s3, &q.k13)) PUSH(f->quads, q);
        }
      }

  for (int b = 1; b < n; b++) /* points at the same distance from a and b */
    for (int a = 0; a < b; a++) {
      uint8_t apex[MAXP];
      int m = 0;
      if (VOID(a, b)) continue;
      for (int o = 0; o < n; o++) {
        if (o == a || o == b || !same(lenv(f, o, a), lenv(f, o, b))) continue;
        for (int i = 0; i < m; i++)
          if ((o >= first || b >= first) && !VOID(apex[i], o))
            PUSH(f->kites, (kite){apex[i], (uint8_t)o, (uint8_t)a, (uint8_t)b});
        apex[m++] = (uint8_t)o;
        if (o < first && b < first) continue;
        vee k = {(uint8_t)o, (uint8_t)a, (uint8_t)b, !figure_turn(f, o, a, b), 0};
        whole(2 * dirv(f, a, b) - dirv(f, o, a) - dirv(f, o, b), &k.k);
        PUSH(f->vees, k);
      }
    }

  for (int o = 0; o < n; o++) /* circles centred at o */
    for (int a = 0; a < n; a++) {
      uint8_t eq[MAXP];
      int m = 0;
      if (a == o) continue;
      for (int b = 0; b < n; b++) {
        if (b == o || b == a || !same(lenv(f, o, a), lenv(f, o, b))) continue;
        for (int i = 0; i < m; i++) {
          const int c = eq[i];
          if (o < first && a < first && b < first && c < first) continue;
          if (VOID(a, b) || VOID(a, c) || VOID(b, c)) continue;
          hub h = {(uint8_t)o, (uint8_t)a, (uint8_t)b, (uint8_t)c, !figure_turn(f, o, b, c), 0};
          whole(dirv(f, o, a) + dirv(f, b, c) - dirv(f, a, b) - dirv(f, a, c) - 90, &h.k);
          PUSH(f->hubs, h);
        }
        eq[m++] = (uint8_t)b;
      }
    }

  for (int b = first > 1 ? first : 1; b < n; b++) /* b is the largest index of both pairs */
    for (int a = 0; a < b; a++)
      for (int q = 1; q <= b; q++)
        for (int p = 0; p < q; p++) {
          if (q == b && p >= a) break;
          const double d = dirv(f, p, q) - dirv(f, a, b);
          if (f->phantoms && ((p != a && VOID(p, a)) || (p != b && VOID(p, b)) || (q != a && VOID(q, a)) ||
                              (q != b && VOID(q, b))))
            continue;
          if (fabs(fabs(d) - 90) < 1e-5)
            PUSH(f->crosses, (cross){(uint8_t)p, (uint8_t)q, (uint8_t)a, (uint8_t)b, d > 0 ? 1 : -1});
        }

  { /* similar triangles */
    LIST(shape) fresh = {0};
    for (int k = first; k < n; k++)
      for (int j = 1; j < k; j++)
        for (int i = 0; i < j; i++)
          if (figure_turn(f, i, j, k)) PUSH(fresh, shape_of(f, i, j, k));
    if (fresh.n) qsort(fresh.v, (size_t)fresh.n, sizeof(shape), by_smin);
    const double tol = 1e-5;
    for (int i = 0, lo = 0; i < fresh.n; i++) {
      const shape *s = &fresh.v[i];
      for (int j = i + 1; j < fresh.n && fresh.v[j].smin < s->smin + tol; j++)
        if (fabs(fresh.v[j].smid - s->smid) < tol) add_twins(f, s, &fresh.v[j]);
      while (lo < f->shapes.n && f->shapes.v[lo].smin < s->smin - tol) lo++;
      for (int j = lo; j < f->shapes.n && f->shapes.v[j].smin < s->smin + tol; j++)
        if (fabs(f->shapes.v[j].smid - s->smid) < tol) add_twins(f, s, &f->shapes.v[j]);
    }
    for (int i = 0; i < fresh.n; i++) PUSH(f->shapes, fresh.v[i]);
    if (f->shapes.n) qsort(f->shapes.v, (size_t)f->shapes.n, sizeof(shape), by_smin);
    free(fresh.v);
  }

  /* pairs of collinear triples */
  for (int i = 0; i < f->triples.n; i++) {
    const triple t = f->triples.v[i];
    const int t_new = i >= old_triples;
    const double r = lenv(f, t.a, t.m) / lenv(f, t.m, t.b);
    if (t_new) {
      uint8_t p, q;
      if (small_ratio(r, 6, &p, &q)) PUSH(f->shares, (share){{t.a, t.m, t.b}, p, q, 0});
      /* angle bisectors: A sees B and C from D's line in the ratio DB : DC */
      const uint8_t e[3][3] = {{t.m, t.a, t.b}, {t.a, t.m, t.b}, {t.b, t.a, t.m}};
      for (int a = 0; a < n; a++) {
        if (!figure_turn(f, a, t.a, t.b)) continue;
        for (int j = 0; j < 3; j++) {
          const int d = e[j][0], b = e[j][1], c = e[j][2];
          if (!same(lenv(f, a, b) * lenv(f, d, c), lenv(f, a, c) * lenv(f, d, b))) continue;
          bisect x = {(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d, 0};
          if (whole(2 * dirv(f, a, d) - dirv(f, a, b) - dirv(f, a, c), &x.k)) PUSH(f->bisects, x);
        }
      }
    }
    for (int j = 0; j < i; j++) {
      const triple u = f->triples.v[j];
      const double s = lenv(f, u.a, u.m) / lenv(f, u.m, u.b);
      for (int flip = 0; flip < 2; flip++) {
        const uint8_t ua = flip ? u.b : u.a, ub = flip ? u.a : u.b;
        if (!same(r, flip ? 1 / s : s)) continue;
        trip2 w = {{t.a, t.m, t.b}, {ua, u.m, ub}};
        if (t_new) PUSH(f->splits, w);
        if (!t_new || VOID(t.a, ua) || VOID(t.m, u.m) || VOID(t.b, ub)) continue;
        if (!figure_turn(f, t.a, t.b, ua) && !figure_turn(f, t.a, t.b, ub)) continue;
        int8_t k;
        if (whole(dirv(f, t.a, ua) - dirv(f, t.b, ub), &k) &&
            whole(dirv(f, t.a, ua) - dirv(f, t.m, u.m), &k))
          PUSH(f->thales, w);
      }
    }
  }
  /* a new point can also turn an old triangle's side into a bisected one */
  for (int a = first; a < n; a++)
    for (int i = 0; i < old_triples; i++) {
      const triple t = f->triples.v[i];
      if (!figure_turn(f, a, t.a, t.b)) continue;
      const uint8_t e[3][3] = {{t.m, t.a, t.b}, {t.a, t.m, t.b}, {t.b, t.a, t.m}};
      for (int j = 0; j < 3; j++) {
        const int d = e[j][0], b = e[j][1], c = e[j][2];
        if (!same(lenv(f, a, b) * lenv(f, d, c), lenv(f, a, c) * lenv(f, d, b))) continue;
        bisect x = {(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d, 0};
        if (whole(2 * dirv(f, a, d) - dirv(f, a, b) - dirv(f, a, c), &x.k)) PUSH(f->bisects, x);
      }
    }

  /* segments whose squares are in a small ratio */
  for (int b = first > 1 ? first : 1; b < n; b++)
    for (int a = 0; a < b; a++) {
      const double x = f->val[SQR][VAR(a, b)];
      for (int d = 1; d <= b; d++)
        for (int c = 0; c < d; c++) {
          if (d == b && c >= a) break;
          gauge g = {(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d, 0, 0};
          const double y = f->val[SQR][VAR(c, d)];
          if (x >= y ? small_ratio(x / y, 9, &g.p, &g.q) : small_ratio(y / x, 9, &g.q, &g.p))
            PUSH(f->gauges, g);
        }
    }

  if (f->use & USE_SQUARES) { /* equal powers of points */
    LIST(item) it = {0};
    for (int b = 1; b < n; b++)
      for (int a = 0; a < b; a++)
        if (!VOID(a, b))
          PUSH(it, (item){f->val[SQR][VAR(a, b)], {(uint8_t)a, (uint8_t)b, 255, 255}, 1, b >= first});
    for (int i = 0; i < f->triples.n; i++) {
      const triple t = f->triples.v[i];
      const uint8_t e[3][3] = {{t.m, t.a, t.b}, {t.a, t.m, t.b}, {t.b, t.a, t.m}};
      for (int j = 0; j < 3; j++)
        for (int o = 0; o < n; o++) {
          const int p = e[j][0], a = e[j][1], b = e[j][2];
          if (o == a || o == b || o == p || VOID(o, p) || !same(lenv(f, o, a), lenv(f, o, b))) continue;
          const double w = lenv(f, p, a) * lenv(f, p, b);
          PUSH(it, (item){w, {(uint8_t)p, (uint8_t)a, (uint8_t)b, (uint8_t)o}, j == 0 ? -1 : 1,
                          i >= old_triples || o >= first});
        }
    }
    if (it.n) qsort(it.v, (size_t)it.n, sizeof(item), by_w);
    for (int i = 0; i < it.n; i++)
      for (int j = i + 1; j < it.n && same(it.v[i].w, it.v[j].w); j++) {
        const item *x = &it.v[i], *y = &it.v[j];
        if (!x->fresh && !y->fresh) continue;
        if (x->p[2] == 255 && y->p[2] == 255) continue; /* that is a gauge */
        power w;
        memcpy(w.i, x->p, 4);
        memcpy(w.j, y->p, 4);
        w.s = (int8_t)(x->s * y->s);
        PUSH(f->powers, w);
      }
    free(it.v);
  }
}

void figure_place(figure *f, const vec *pts, int n) {
  const int first = f->n;
  for (int k = 0; k < n; k++) f->pt[first + k] = pts[k];
  f->n = first + n;
  for (int j = first; j < f->n; j++) {
    f->loc[j] = (uint8_t)j;
    for (int i = 0; i < j; i++) {
      const int v = VAR(i, j);
      const double x = f->pt[j].x - f->pt[i].x, y = f->pt[j].y - f->pt[i].y, q = x * x + y * y;
      if (q < 1e-16) { /* no rule may use this pair */
        if (f->loc[j] == j) f->loc[j] = f->loc[i], f->phantoms++;
        f->pt[j] = f->pt[i]; /* exactly, or a triangle on both would not look flat */
        for (int s = 0; s < NSYS; s++) f->val[s][v] = NAN;
        continue;
      }
      double d = atan2(y, x) * DEG;
      if (d < 0) d += 180;
      if (d >= 180) d -= 180;
      f->val[DIR][v] = d;
      f->val[SQR][v] = q;
      f->val[LEN][v] = sqrt(q);
      f->val[LOG][v] = 0.5 * log(q);
    }
  }
  for (int s = 0; s < NSYS; s++) sys_grow(&f->sys[s], nvars(f->n), &f->rng);
  scan(f, first);
}

/* ---------- facts ---------- */

int fact_rels(const figure *f, const fact *g, rel *out) {
  const uint8_t *p = g->p;
  int n = 0;
  switch (g->pred) {
    case P_COLL:
      for (int i = 2; i < g->n; i++) out[n++] = rel_parallel(f, p[0], p[1], p[0], p[i]);
      break;
    case P_PARA: out[n++] = rel_parallel(f, p[0], p[1], p[2], p[3]); break;
    case P_PERP: out[n++] = rel_perp(f, p[0], p[1], p[2], p[3]); break;
    case P_CONG: out[n++] = rel_equal(p[0], p[1], p[2], p[3]); break;
    case P_EQANGLE: {
      rel r = rel_new(DIR);
      rel_put(&r, VAR(p[2], p[3]), 1);
      rel_put(&r, VAR(p[0], p[1]), -1);
      rel_put(&r, VAR(p[6], p[7]), -1);
      rel_put(&r, VAR(p[4], p[5]), 1);
      rel_angle(f, &r, 0);
      out[n++] = r;
      break;
    }
    case P_EQRATIO: out[n++] = rel_ratio(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]); break;
    case P_CYCLIC:
      for (int i = 3; i < g->n; i++) {
        rel r = rel_new(DIR);
        rel_put(&r, VAR(p[2], p[0]), 1);
        rel_put(&r, VAR(p[2], p[1]), -1);
        rel_put(&r, VAR(p[i], p[0]), -1);
        rel_put(&r, VAR(p[i], p[1]), 1);
        rel_angle(f, &r, 0);
        out[n++] = r;
      }
      break;
    case P_MIDP:
      out[n++] = rel_parallel(f, p[0], p[1], p[0], p[2]);
      out[n++] = rel_equal(p[0], p[1], p[0], p[2]);
      break;
    case P_SIMTRI:
    case P_CONTRI: {
      const int s = figure_turn(f, p[0], p[1], p[2]) * figure_turn(f, p[3], p[4], p[5]);
      out[n++] = rel_corner(f, p[0], p[1], p[2], p[3], p[4], p[5], s);
      out[n++] = rel_corner(f, p[1], p[2], p[0], p[4], p[5], p[3], s);
      out[n++] = rel_ratio(p[0], p[1], p[1], p[2], p[3], p[4], p[4], p[5]);
      if (g->pred == P_CONTRI) out[n++] = rel_equal(p[0], p[1], p[3], p[4]);
      break;
    }
    case P_RCONST:
      if (rel_scale(&out[n], LOG, p[0], p[1], p[2], p[3], g->num[0] * g->num[0],
                    g->num[1] * g->num[1]))
        n++;
      break;
    case P_ACONST: {
      rel r = rel_new(DIR);
      rel_put(&r, VAR(p[1], p[2]), 1);
      rel_put(&r, VAR(p[1], p[0]), -1);
      rel_angle(f, &r, g->num[0]);
      out[n++] = r;
      break;
    }
  }
  return n;
}

int figure_given(figure *f, const fact *h) {
  rel r[32];
  int n = fact_rels(f, h, r);
  /* three points on a line have three equal directions, four on a circle three equal sums */
  const uint8_t *p = h->p;
  if (h->pred == P_COLL || h->pred == P_MIDP)
    for (int i = 2; i < h->n; i++) r[n++] = rel_parallel(f, p[0], p[1], p[1], p[i]);
  if (h->pred == P_CYCLIC)
    for (int i = 3; i < h->n; i++) {
      r[n] = rel_new(DIR);
      rel_put(&r[n], VAR(p[0], p[1]), 1);
      rel_put(&r[n], VAR(p[2], p[i]), 1);
      rel_put(&r[n], VAR(p[0], p[2]), -1);
      rel_put(&r[n], VAR(p[1], p[i]), -1);
      rel_angle(f, &r[n], 0);
      n++;
    }
  for (int i = 0; i < n; i++) figure_add(f, &r[i], R_GIVEN, h->p, h->n, NULL, 0);
  return n;
}

int figure_knows(const figure *f, const fact *g) {
  rel r[16];
  const int n = fact_rels(f, g, r);
  for (int i = 0; i < n; i++)
    if (!figure_implies(f, &r[i])) return 0;
  return n > 0;
}

int figure_load(figure *f, const problem *p, const vec *pts) {
  figure_place(f, pts, p->npt);
  for (int k = 0; k < p->nclause; k++) {
    fact h[16];
    const int n = clause_facts(p, k, h, 16);
    for (int i = 0; i < n; i++) figure_given(f, &h[i]);
  }
  return f->bad == 0;
}
