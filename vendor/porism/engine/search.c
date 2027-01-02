/* Auxiliary points.
 *
 * When the closure of a figure does not contain the goal, a proof may still exist that talks about
 * points nobody drew. An attempt adds a handful of constructions at once to the closed figure and
 * closes it again; points that turn out to be unnecessary are removed afterwards.
 *
 * Which points? The diagram is a good judge: a point through which an unusual number of lines and
 * circles pass is worth a name. Each point is the winner of a small contest between random
 * constructions, scored by the coincidences they create.
 */
#include <limits.h>
#include <math.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "porism.h"

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (double)t.tv_sec + 1e-9 * (double)t.tv_nsec;
}

static int below(uint64_t *rng, int n) { return (int)(mix64(rng) % (uint64_t)n); }

/* The menu of constructions. Letters are existing points; `x` is the new one. */
static const struct {
  int weight, n;
  const char *def[2], *arg[2];
} menu[] = {
    {24, 4, {"on_line", "on_line"}, {"xab", "xcd"}},
    {14, 3, {"foot", 0}, {"xabc", 0}},
    {9, 2, {"midpoint", 0}, {"xab", 0}},
    {8, 3, {"circle", 0}, {"xabc", 0}},
    {8, 3, {"reflect", 0}, {"xabc", 0}},
    {5, 2, {"mirror", 0}, {"xab", 0}},
    {10, 4, {"on_line", "on_circum"}, {"xab", "xacd"}},
    {6, 4, {"on_line", "on_circle"}, {"xab", "xcd"}},
    {7, 5, {"on_circum", "on_circum"}, {"xabc", "xade"}},
    {7, 5, {"on_pline", "on_line"}, {"xabc", "xde"}},
    {6, 5, {"on_tline", "on_line"}, {"xabc", "xde"}},
    {3, 3, {"parallelogram", 0}, {"abcx", 0}},
    {3, 3, {"on_circle", "on_line"}, {"xab", "xac"}},
    {2, 4, {"on_bline", "on_line"}, {"xab", "xcd"}},
    {2, 3, {"incenter", 0}, {"xabc", 0}},
};
enum { NMENU = sizeof menu / sizeof menu[0] };

static int menu_def[NMENU][2], menu_total;
static pthread_once_t menu_once = PTHREAD_ONCE_INIT;

static void menu_init(void) {
  int total = 0;
  for (int i = 0; i < NMENU; i++) {
    for (int j = 0; j < 2; j++)
      menu_def[i][j] = menu[i].def[j] ? definition_find(menu[i].def[j], strlen(menu[i].def[j])) : -1;
    total += menu[i].weight;
  }
  menu_total = total;
}

/* How conspicuous x is: lines and circles through x that already pass through two or three points,
 * circles through x centred at one, points of the figure at the same distance from x. */
static int coincidences(const vec *P, int n, vec x) {
  double d2[MAXP];
  vec u[MAXP], inv[MAXP];
  int score = 0;
  for (int i = 0; i < n; i++) {
    u[i] = (vec){P[i].x - x.x, P[i].y - x.y};
    d2[i] = u[i].x * u[i].x + u[i].y * u[i].y;
    inv[i] = (vec){u[i].x / d2[i], u[i].y / d2[i]};
  }
  uint64_t seen = 0; /* points on a line through x that was counted */
  for (int i = 0; i < n; i++) {
    int line = 0, circle = 0;
    for (int j = 0; j < n; j++) {
      if (j == i) continue;
      const double p = u[i].x * u[j].y, q = u[i].y * u[j].x;
      if (j > i && fabs(p - q) < 1e-9 * (fabs(p) + fabs(q)) && !(seen >> i & 1)) line++, seen |= 1ull << j;
      if (j > i && fabs(d2[i] - d2[j]) < 1e-9 * d2[i]) score++;
      const double dx = P[i].x - P[j].x, dy = P[i].y - P[j].y;
      circle |= fabs(dx * dx + dy * dy - d2[i]) < 1e-9 * d2[i]; /* centred at i */
    }
    score += 2 * line + 2 * circle;
  }
  /* an inversion centred at x turns circles through x into lines */
  for (int k = 2; k < n; k++)
    for (int j = 1; j < k; j++) {
      const double ax = inv[k].x - inv[j].x, ay = inv[k].y - inv[j].y;
      const double m = 1e-9 * (fabs(ax) + fabs(ay));
      for (int i = 0; i < j; i++) {
        const double bx = inv[i].x - inv[j].x, by = inv[i].y - inv[j].y;
        if (fabs(ax * by - ay * bx) >= m * (fabs(bx) + fabs(by))) continue;
        const double l = P[i].x * (P[j].y - P[k].y) + P[j].x * (P[k].y - P[i].y) + P[k].x * (P[i].y - P[j].y);
        score += fabs(l) > 1e-7;
      }
    }
  return score;
}

static int random_clause(problem *p, vec *pts, uint64_t *rng, int recent, clause *c) {
  int w = below(rng, menu_total), k = 0;
  while (w >= menu[k].weight) w -= menu[k++].weight;
  const int n = p->npt;
  uint8_t pick[6];
  if (menu[k].n > n) return 0;
  for (int i = 0; i < menu[k].n; i++) {
    int again;
    do {
      pick[i] = (uint8_t)below(rng, n);
      again = 0;
      for (int j = 0; j < i; j++) again |= pick[j] == pick[i];
    } while (again);
  }
  /* sometimes insist on the most recent auxiliary point */
  if (recent && (mix64(rng) & 1)) {
    const uint8_t last = (uint8_t)(n - 1);
    int seen = 0;
    for (int i = 0; i < menu[k].n; i++) seen |= pick[i] == last;
    if (!seen) pick[below(rng, menu[k].n)] = last;
  }
  memset(c, 0, sizeof *c);
  c->npt = 1;
  c->pt[0] = (uint8_t)n;
  for (int j = 0; j < 2 && menu_def[k][j] >= 0; j++) {
    call *q = &c->calls[c->ncall++];
    q->def = (uint8_t)menu_def[k][j];
    for (const char *s = menu[k].arg[j]; *s; s++) q->arg[q->narg++] = *s == 'x' ? (uint8_t)n : pick[*s - 'a'];
  }
  p->cl[p->nclause] = *c;
  p->nclause++;
  const int ok = sketch_clause(p, p->nclause - 1, pts, rng);
  p->nclause--;
  if (!ok) return 0;
  const vec x = pts[n];
  if (!(fabs(x.x) < 12 && fabs(x.y) < 12)) return 0;
  for (int i = 0; i < n; i++)
    if (hypot(x.x - pts[i].x, x.y - pts[i].y) < 1e-3) return 0;
  return 1;
}

/* x1, x2, ... skipping names that are taken */
static void name_point(problem *p, int n) {
  for (int id = 1, used = 1; used; id++) {
    snprintf(p->pt[n], NAMELEN, "x%d", id % 100000);
    used = 0;
    for (int i = 0; i < n; i++) used |= !strcmp(p->pt[i], p->pt[n]);
  }
}

/* Append one auxiliary point to a problem and its diagram: the best of `contest` candidates. */
int propose(problem *p, vec *pts, uint64_t *rng, int contest, int recent) {
  pthread_once(&menu_once, menu_init);
  if (p->npt >= MAXP || p->nclause >= MAXP) return 0;
  clause best, c;
  vec at = {0, 0};
  int top = -1;
  for (int i = 0, tries = 0; i < contest && tries < 40 * contest; tries++) {
    if (!random_clause(p, pts, rng, recent, &c)) continue;
    i++;
    const int s = contest > 1 ? coincidences(pts, p->npt, pts[p->npt]) : 0;
    if (s > top) top = s, best = c, at = pts[p->npt];
  }
  if (top < 0) return 0;
  const int n = p->npt;
  name_point(p, n);
  p->owner[n] = (uint8_t)p->nclause;
  p->cl[p->nclause++] = best;
  p->npt++;
  pts[n] = at;
  return 1;
}

typedef struct {
  int type; /* 0: line ab; 1: circle around a through b; 2: circle abc */
  uint8_t a, b, c;
  double u, v; /* direction, or centre */
} curve;

static int put_curve(curve *list, int n, int max, curve c) {
  for (int i = 0; i < n; i++)
    if ((list[i].type == 0) == (c.type == 0) &&
        (c.type ? hypot(list[i].u - c.u, list[i].v - c.v) < 1e-7
                : fabs(remainder(list[i].u - c.u, 3.14159265358979323846)) < 1e-9))
      return n;
  if (n < max) list[n++] = c;
  return n;
}

/* The lines and circles of the figure that pass through point g. */
static int curves_through(const vec *P, int n, int g, uint64_t *rng, curve *list, int max) {
  int m = 0, order[MAXP], k = 0;
  const vec x = P[g];
  for (int i = 0; i < n; i++)
    if (hypot(P[i].x - x.x, P[i].y - x.y) > 1e-8) order[k++] = i;
  for (int i = k - 1; i > 0; i--) { /* so that the names of a curve vary */
    const int j = below(rng, i + 1), t = order[i];
    order[i] = order[j];
    order[j] = t;
  }
  vec inv[MAXP];
  for (int i = 0; i < k; i++) {
    const vec p = P[order[i]];
    const double ux = p.x - x.x, uy = p.y - x.y, d = ux * ux + uy * uy;
    inv[i] = (vec){ux / d, uy / d};
    for (int j = 0; j < k; j++) {
      const vec q = P[order[j]];
      const double vx = q.x - x.x, vy = q.y - x.y, pq = hypot(p.x - q.x, p.y - q.y);
      if (j == i || pq < 1e-8) continue;
      if (j < i && fabs(ux * vy - uy * vx) < 1e-9 * (fabs(ux * vy) + fabs(uy * vx)))
        m = put_curve(list, m, max, (curve){0, (uint8_t)order[i], (uint8_t)order[j], 0, atan2(uy, ux), 0});
      if (fabs(pq * pq - d) < 1e-9 * d)
        m = put_curve(list, m, max, (curve){1, (uint8_t)order[i], (uint8_t)order[j], 0, p.x, p.y});
    }
  }
  for (int c = 2; c < k; c++)
    for (int b = 1; b < c; b++) {
      const double ax = inv[c].x - inv[b].x, ay = inv[c].y - inv[b].y, l = fabs(ax) + fabs(ay);
      for (int a = 0; a < b; a++) {
        const double bx = inv[a].x - inv[b].x, by = inv[a].y - inv[b].y, h = ax * by - ay * bx;
        if (fabs(h) > 1e-9 * l * (fabs(bx) + fabs(by))) continue;
        /* the image of a circle is the line q . inv = 1 with q the diameter from g */
        const double w = inv[b].x * ay - inv[b].y * ax;
        if (fabs(w) < 1e-7 * l) continue; /* a line, not a circle */
        m = put_curve(list, m, max, (curve){2, (uint8_t)order[a], (uint8_t)order[b], (uint8_t)order[c],
                                            x.x + ay / w / 2, x.y - ax / w / 2});
      }
    }
  return m;
}

/* A phantom: a point of the goal, constructed again from two curves that seem to pass through it.
 * If the new point can be shown to have the property, and to be the old one, that is a proof. */
static int phantom(problem *p, vec *pts, uint64_t *rng) {
  static const char *const name[3] = {"on_line", "on_circle", "on_circum"};
  if (p->npt >= MAXP || p->nclause >= MAXP) return 0;
  const int g = p->goal.p[below(rng, p->goal.n)], n = p->npt;
  if (p->cl[p->owner[g]].npt != 1 || p->cl[p->owner[g]].calls[0].narg < 3) return 0; /* a free point */
  curve list[64];
  const int m = curves_through(pts, n, g, rng, list, 64);
  if (m < 2) return 0;
  const int i = below(rng, m), j = (i + 1 + below(rng, m - 1)) % m;
  clause *c = &p->cl[p->nclause];
  memset(c, 0, sizeof *c);
  c->npt = 1;
  c->pt[0] = (uint8_t)n;
  for (int e = 0; e < 2; e++) {
    const curve *u = &list[e ? j : i];
    call *q = &c->calls[c->ncall++];
    q->def = (uint8_t)definition_find(name[u->type], strlen(name[u->type]));
    q->arg[q->narg++] = (uint8_t)n;
    q->arg[q->narg++] = u->a;
    q->arg[q->narg++] = u->b;
    if (u->type == 2) q->arg[q->narg++] = u->c;
  }
  name_point(p, n);
  pts[n] = pts[g];
  p->owner[n] = (uint8_t)p->nclause++;
  p->npt++;
  return 1;
}

int drawing_closes(const problem *p, const vec *pts, int use) {
  figure *f = figure_new(p->npt, use, 1);
  figure_load(f, p, pts);
  const int ok = figure_close(f, &p->goal, 200) && !f->bad;
  figure_free(f);
  return ok;
}

/* Remove point k, which belongs to the last clauses, if nothing else uses it. */
int drawing_remove(problem *p, vec *pts, int k) {
  const int cl = p->owner[k];
  for (int i = cl + 1; i < p->nclause; i++)
    for (int j = 0; j < p->cl[i].ncall; j++)
      for (int a = 0; a < p->cl[i].calls[j].narg; a++)
        if (p->cl[i].calls[j].arg[a] == k) return 0;
  for (int i = k; i + 1 < p->npt; i++) {
    memcpy(p->pt[i], p->pt[i + 1], NAMELEN);
    pts[i] = pts[i + 1];
    p->owner[i] = (uint8_t)(p->owner[i + 1] - 1);
  }
  for (int i = cl; i + 1 < p->nclause; i++) {
    p->cl[i] = p->cl[i + 1];
    p->cl[i].pt[0]--;
    for (int j = 0; j < p->cl[i].ncall; j++)
      for (int a = 0; a < p->cl[i].calls[j].narg; a++)
        if (p->cl[i].calls[j].arg[a] > k) p->cl[i].calls[j].arg[a]--;
  }
  p->npt--;
  p->nclause--;
  return 1;
}

/* ---------- by-products ----------
 *
 * An attempt that misses the goal may still prove something new about the points of the original
 * figure. The auxiliary points are gone, the fact stays: later attempts start from it. The final
 * proof contains the auxiliary points of every by-product it relies on.
 */

void frames_set(frames *w, const figure *base) {
  for (int s = 0; s < NSYS; s++) {
    w->v[s] = realloc(w->v[s], (size_t)base->sys[s].nv * sizeof(int16_t));
    w->n[s] = sys_frame(&base->sys[s], w->v[s]);
  }
}

void frames_free(frames *w) {
  for (int s = 0; s < NSYS; s++) free(w->v[s]);
}

/* independent facts about the points of `base` that `f` knows and `base` does not */
int figure_gain(figure *base, const frames *w, const figure *f, int learn) {
  int g = 0;
  for (int s = 0; s < NSYS; s++) {
    if (s == SQR && !(base->use & USE_SQUARES)) continue;
    g += sys_gain(&base->sys[s], w->v[s], &f->sys[s], learn);
  }
  return g;
}

enum {
  BATCH = 64,    /* attempts between two updates of the base figure */
  EPISODE = 512, /* attempts per episode, and per extension of a fruitful one */
  STAY = 4       /* extensions of one episode */
};

typedef struct {
  const search_options *o;
  drawing from;             /* the figure that attempts extend */
  figure *base;             /* what is known about it */
  frames frame;
  double start;
  long first, last;         /* the batch */
  atomic_long next, found;  /* next attempt to run, smallest attempt that succeeded */
  figure *useful[BATCH];    /* closed figures that know more than the base */
  drawing **kept;           /* the drawings that taught something */
  int nkept;
} job;

uint64_t stream(uint64_t seed, uint64_t kind, uint64_t i) {
  uint64_t s = seed * 0x2545F4914F6CDD1Dull + kind;
  s = mix64(&s) + i * 0xD6E8FEB86659FD93ull; /* mix64 adds a constant to its state: hash i, or */
  return mix64(&s);                          /* neighbouring attempts would share their numbers */
}

/* Add the points somebody else thought of, except those that cannot be read or drawn. */
static void take_idea(drawing *d, const char *text, uint64_t *rng) {
  char one[512], err[64];
  for (size_t len; *text; text += len, text += strspn(text, "; ")) {
    len = strcspn(text, ";");
    if (len >= sizeof one) continue;
    memcpy(one, text, len);
    one[len] = 0;
    const int n = d->p.npt, k = d->p.nclause;
    int drawn = 0;
    if (clause_append(&d->p, one, err, sizeof err))
      for (int tries = 0; tries < 4 && !drawn; tries++) drawn = sketch_clause(&d->p, k, d->pts, rng);
    if (drawn) continue;
    d->p.npt = n;
    d->p.nclause = k;
  }
}

/* The figure of one attempt: the base and its auxiliary points. */
static void setup(const job *j, long attempt, drawing *d) {
  uint64_t rng = stream(j->o->seed, 0, (uint64_t)attempt);
  const int n = j->from.p.npt;
  d->p = j->from.p;
  memcpy(d->pts, j->from.pts, (size_t)n * sizeof(vec));
  if (attempt < j->o->nideas) {
    take_idea(d, j->o->ideas[attempt], &rng);
    return;
  }
  /* one attempt in eight rebuilds a point of the goal, first or last */
  const int ghost = attempt % 8 != 7 || j->o->forget ? -1 : mix64(&rng) & 1 ? 0 : j->o->points - 1;
  for (int i = 0; i < j->o->points; i++)
    if (!(i == ghost && phantom(&d->p, d->pts, &rng)) && !propose(&d->p, d->pts, &rng, j->o->contest, i > 0))
      break;
}

/* Add the points and clauses of d beyond the first n points to a copy of f. */
figure *figure_extend(const figure *f, const drawing *d) {
  const int n = f->n;
  figure *g = figure_copy(f, d->p.npt);
  if (d->p.npt == n) return g;
  figure_place(g, d->pts + n, d->p.npt - n);
  for (int k = d->p.owner[n]; k < d->p.nclause; k++) {
    fact h[16];
    const int m = clause_facts(&d->p, k, h, 16);
    for (int a = 0; a < m; a++) figure_given(g, &h[a]);
  }
  return g;
}

static void *work(void *arg) {
  job *j = arg;
  drawing *d = malloc(sizeof *d);
  for (;;) {
    const long i = atomic_fetch_add(&j->next, 1);
    if (i >= j->last || i > atomic_load(&j->found)) break;
    if (j->o->seconds > 0 && now() - j->start > j->o->seconds) break;
    setup(j, i, d);
    if (d->p.npt == j->from.p.npt) continue;
    figure *f = figure_extend(j->base, d);
    if (figure_close(f, &d->p.goal, 200) && !f->bad) {
      long old = atomic_load(&j->found);
      while (i < old && !atomic_compare_exchange_weak(&j->found, &old, i)) {}
    } else if (!j->o->forget && !f->bad && figure_gain(j->base, &j->frame, f, 0)) {
      j->useful[i - j->first] = f;
      continue;
    }
    figure_free(f);
  }
  free(d);
  return NULL;
}

/* Run the attempts first..last-1; returns the first that succeeded, or -1. */
static long run_batch(job *j) {
  pthread_t th[64];
  const int nt = j->o->threads < 1 ? 1 : j->o->threads > 64 ? 64 : j->o->threads;
  atomic_init(&j->next, j->first);
  atomic_init(&j->found, LONG_MAX);
  for (int i = 1; i < nt; i++) pthread_create(&th[i], NULL, work, j);
  work(j);
  for (int i = 1; i < nt; i++) pthread_join(th[i], NULL);
  const long hit = atomic_load(&j->found);
  return hit == LONG_MAX ? -1 : hit;
}

static drawing *keep(job *j) {
  j->kept = realloc(j->kept, (size_t)(j->nkept + 1) * sizeof *j->kept);
  return j->kept[j->nkept++] = malloc(sizeof(drawing));
}

static void forget(job *j) {
  for (int i = 0; i < j->nkept; i++) free(j->kept[i]);
  j->nkept = 0;
}

/* Remove the points without which the drawing still teaches the base as much. */
static void trim(const job *j, drawing *d, int worth) {
  drawing *e = malloc(sizeof *e);
  for (int k = d->p.npt - 1; k >= j->from.p.npt; k--) {
    *e = *d;
    if (!drawing_remove(&e->p, e->pts, k)) continue;
    figure *f = figure_extend(j->base, e);
    figure_close(f, NULL, 200);
    if (!f->bad && figure_gain(j->base, &j->frame, f, 0) >= worth) *d = *e;
    figure_free(f);
  }
  free(e);
}

/* Teach the base what the useful attempts of the batch found. */
static int learn(job *j) {
  int learned = 0;
  for (int i = 0; i < BATCH; i++) {
    figure *f = j->useful[i];
    j->useful[i] = NULL;
    if (!f) continue;
    const int worth = figure_gain(j->base, &j->frame, f, 0);
    if (worth) {
      drawing *d = keep(j);
      setup(j, j->first + i, d);
      trim(j, d, worth);
      figure_gain(j->base, &j->frame, f, 1);
      frames_set(&j->frame, j->base);
      learned++;
    }
    figure_free(f);
  }
  if (learned) {
    figure_close(j->base, NULL, 200);
    frames_set(&j->frame, j->base);
  }
  return learned;
}

/* Arguments that can be exchanged: `on_line x a b` is `on_line x b a`. First and last position. */
static const struct {
  const char *name;
  int8_t first, last;
} symmetric[] = {
    {"on_line", 1, 2},  {"on_circum", 1, 3}, {"on_bline", 1, 2}, {"on_pline", 2, 3},
    {"on_tline", 2, 3}, {"midpoint", 1, 2},  {"foot", 2, 3},     {"circle", 1, 3},
    {"reflect", 2, 3},  {"incenter", 1, 3},
};

/* The call with point `i` called `j`, and exchangeable arguments in increasing order. */
static call normal_call(const call *q, int i, int j) {
  call r = *q;
  for (int a = 0; a < r.narg; a++)
    if (r.arg[a] == i) r.arg[a] = (uint8_t)j;
  for (size_t k = 0; k < sizeof symmetric / sizeof symmetric[0]; k++) {
    if (strcmp(definitions[r.def].name, symmetric[k].name)) continue;
    for (int a = symmetric[k].first; a <= symmetric[k].last; a++)
      for (int c = a; c > symmetric[k].first && r.arg[c] < r.arg[c - 1]; c--) {
        const uint8_t t = r.arg[c];
        r.arg[c] = r.arg[c - 1];
        r.arg[c - 1] = t;
      }
  }
  return r;
}

/* Whether clause c for point i and clause d for point j say the same, in any order. */
static int same_construction(const clause *c, const clause *d, int i, int j) {
  if (c->ncall != d->ncall) return 0;
  for (int k = 0; k < c->ncall; k++) {
    const call q = normal_call(&c->calls[k], i, j);
    int found = 0;
    for (int m = 0; m < d->ncall && !found; m++) {
      const call r = normal_call(&d->calls[m], j, j);
      found = q.def == r.def && q.narg == r.narg && q.num == r.num && !memcmp(q.arg, r.arg, q.narg);
    }
    if (!found) return 0;
  }
  return 1;
}

static int append_points(drawing *r, const drawing *q, int n) {
  uint8_t to[MAXP];
  for (int i = 0; i < n; i++) to[i] = (uint8_t)i;
  if (q->p.npt == n) return 1;
  for (int k = q->p.owner[n]; k < q->p.nclause; k++) {
    clause c = q->p.cl[k];
    const int x = c.pt[0], m = r->p.npt;
    if (m >= MAXP || r->p.nclause >= MAXP) return 0;
    to[x] = (uint8_t)m;
    c.pt[0] = (uint8_t)m;
    for (int i = 0; i < c.ncall; i++)
      for (int a = 0; a < c.calls[i].narg; a++) c.calls[i].arg[a] = to[c.calls[i].arg[a]];
    int same = -1;
    for (int i = n; i < m && same < 0; i++)
      if (hypot(r->pts[i].x - q->pts[x].x, r->pts[i].y - q->pts[x].y) < 1e-8 &&
          same_construction(&r->p.cl[r->p.owner[i]], &c, i, m))
        same = i;
    if (same >= 0) {
      to[x] = (uint8_t)same;
      continue;
    }
    r->pts[m] = q->pts[x];
    name_point(&r->p, m);
    r->p.owner[m] = (uint8_t)r->p.nclause;
    r->p.cl[r->p.nclause++] = c;
    r->p.npt++;
  }
  return 1;
}

/* The smallest union of the drawings (dropping whole drawings, then points) that still works:
 * proves the goal, or, with `j`, teaches the base as much as `worth`. */
static int works(const drawing *d, int use, const job *j, int worth) {
  if (!j) return drawing_closes(&d->p, d->pts, use);
  figure *f = figure_extend(j->base, d);
  figure_close(f, NULL, 200);
  const int ok = !f->bad && figure_gain(j->base, &j->frame, f, 0) >= worth;
  figure_free(f);
  return ok;
}

/* What the drawings have to achieve together: prove the goal, or teach j's base `worth` facts. */
typedef struct {
  const drawing *from; /* the figure */
  const figure *start; /* what is known about it */
  const fact *goal;
  const job *j;
  int worth;
} task;

/* Learn from the drawings that are on, one after the other, as the search did. The points of
 * drawing `own`, if any, stay in the figure: the others may teach something about them. */
static int replay(const task *t, drawing **kept, const uint8_t *on, int nkept, int own) {
  const int n = t->from->p.npt;
  drawing *b = malloc(sizeof *b), *d = malloc(sizeof *d);
  *b = *t->from;
  if (own >= 0 && on[own]) append_points(b, kept[own], n);
  figure *base = figure_extend(t->start, b);
  int ok = figure_close(base, t->goal, 200) && t->goal && !base->bad;
  frames w;
  memset(&w, 0, sizeof w);
  frames_set(&w, base);
  for (int k = 0; k < nkept && !ok; k++) {
    if (!on[k] || k == own) continue;
    *d = *b;
    if (!append_points(d, kept[k], n) || d->p.npt == b->p.npt) continue;
    figure *f = figure_extend(base, d);
    const int done = figure_close(f, t->goal, 200);
    if (!f->bad) {
      if (t->goal && done) {
        ok = 1;
      } else if (figure_gain(base, &w, f, 1)) {
        ok = figure_close(base, t->goal, 200) && t->goal && !base->bad;
        frames_set(&w, base);
      }
    }
    figure_free(f);
  }
  if (!t->goal) ok = !base->bad && figure_gain(t->j->base, &t->j->frame, base, 0) >= t->worth;
  frames_free(&w);
  figure_free(base);
  free(b);
  free(d);
  return ok;
}

/* Switch off the drawings that are not needed, then drop the points that are not needed. */
static int sift(const task *t, drawing **kept, uint8_t *on, int nkept, int own) {
  memset(on, 1, (size_t)nkept);
  if (!replay(t, kept, on, nkept, own)) return 0;
  uint8_t *was = malloc((size_t)nkept);
  for (int size = (nkept + 1) / 2; size; size /= 2)
    for (int hi = nkept; hi > 0; hi -= size) {
      const int lo = hi > size ? hi - size : 0;
      if (!memchr(on + lo, 1, (size_t)(hi - lo))) continue;
      memcpy(was, on, (size_t)nkept);
      memset(on + lo, 0, (size_t)(hi - lo));
      if (!replay(t, kept, on, nkept, own)) memcpy(on, was, (size_t)nkept);
    }
  free(was);
  drawing *full = malloc(sizeof *full);
  for (int k = 0; k < nkept; k++)
    for (int x = kept[k]->p.npt - 1; on[k] && x >= t->from->p.npt; x--) {
      *full = *kept[k];
      if (!drawing_remove(&kept[k]->p, kept[k]->pts, x) || !replay(t, kept, on, nkept, own))
        *kept[k] = *full;
    }
  free(full);
  return 1;
}

/* One drawing that achieves on its own what the kept ones achieve together. */
static int distil(const task *t, drawing **all, int nall, int own, int use, drawing *out) {
  const drawing *from = t->from;
  const job *j = t->j;
  const int n = from->p.npt, worth = t->worth;
  uint8_t *on = malloc((size_t)nall + 1);
  drawing **kept = malloc((size_t)(nall + 1) * sizeof *kept);
  int nkept = 0;
  const int sifted = sift(t, all, on, nall, own);
  for (int k = 0; k < nall; k++)
    if (!sifted || on[k]) kept[nkept++] = all[k];
  memset(on, 1, (size_t)nall + 1);
  drawing *d = malloc(sizeof *d);
  int solved = 0;
  for (int i = nkept; i >= 0; i--) { /* first with everything, then without drawing i */
    if (i < nkept) on[i] = 0;
    *d = *from;
    int ok = 1;
    for (int k = 0; k < nkept && ok; k++)
      if (on[k]) ok = append_points(d, kept[k], n);
    if (ok && works(d, use, j, worth)) *out = *d, solved = 1;
    else if (i < nkept) on[i] = 1;
  }
  for (int k = out->p.npt - 1; solved && k >= n; k--) {
    *d = *out;
    if (drawing_remove(&d->p, d->pts, k) && works(d, use, j, worth)) *out = *d;
  }
  free(d);
  free(on);
  free(kept);
  return solved;
}

/* ---------- the points that open an episode ---------- */

typedef struct {
  vec x;
  int score, ndef;
  clause def[8]; /* different constructions of the same point give different facts to start from */
} nominee;

typedef struct {
  int n, cap;
  struct { vec x; clause def; } *v;
} ballot;

static int by_score(const void *a, const void *b) {
  const nominee *x = a, *y = b;
  if (x->score != y->score) return y->score - x->score;
  return x->x.x != y->x.x ? (x->x.x > y->x.x) - (x->x.x < y->x.x) : (x->x.y > y->x.y) - (x->x.y < y->x.y);
}

static void put_point(drawing *d, vec x, const clause *c) {
  const int n = d->p.npt;
  d->pts[n] = x;
  name_point(&d->p, n);
  d->p.owner[n] = (uint8_t)d->p.nclause;
  d->p.cl[d->p.nclause++] = *c;
  d->p.npt++;
}

/* The most conspicuous points among a few thousand random constructions, in order. Two
 * constructions of one point are both listed if each knows something the other does not. */
static ballot *nominate(const drawing *d, const figure *base, uint64_t rng) {
  enum { TRIES = 8192, POINTS = 256 };
  problem p = d->p;
  vec pts[MAXP];
  memcpy(pts, d->pts, sizeof pts);
  int n = 0;
  nominee *all = malloc(TRIES * sizeof *all);
  int32_t *cell = malloc(65536 * sizeof(int32_t));
  memset(cell, 0xff, 65536 * sizeof(int32_t));
  for (int i = 0; i < TRIES && p.npt < MAXP && p.nclause < MAXP; i++) {
    clause c;
    if (!random_clause(&p, pts, &rng, 0, &c)) continue;
    const vec x = pts[p.npt];
    uint64_t key = (uint64_t)(int64_t)llround(x.x * 1e6) * 0x9E3779B97F4A7C15ull + (uint64_t)(int64_t)llround(x.y * 1e6);
    uint32_t h = (uint32_t)(mix64(&key) & 65535);
    while (cell[h] >= 0 && hypot(all[cell[h]].x.x - x.x, all[cell[h]].x.y - x.y) > 1e-6) h = (h + 1) & 65535;
    if (cell[h] < 0) {
      cell[h] = n;
      all[n++] = (nominee){.x = x, .score = coincidences(pts, p.npt, x)};
    }
    nominee *m = &all[cell[h]];
    if (m->ndef < 8) m->def[m->ndef++] = c;
  }
  if (n) qsort(all, (size_t)n, sizeof *all, by_score);

  ballot *b = calloc(1, sizeof *b);
  drawing *e = malloc(sizeof *e);
  for (int i = 0; i < n && i < POINTS; i++) {
    figure *f[8];
    frames w[8];
    memset(w, 0, sizeof w);
    for (int k = 0; k < all[i].ndef; k++) {
      *e = *d;
      put_point(e, all[i].x, &all[i].def[k]);
      f[k] = figure_extend(base, e);
      figure_close(f[k], NULL, 200);
      frames_set(&w[k], f[k]);
      int covered = f[k]->bad;
      for (int g = 0; g < k && !covered; g++) covered = f[g] && !figure_gain(f[g], &w[g], f[k], 0);
      if (covered) {
        figure_free(f[k]);
        f[k] = NULL;
        continue;
      }
      for (int g = 0; g < k; g++)
        if (f[g] && !figure_gain(f[k], &w[k], f[g], 0)) figure_free(f[g]), f[g] = NULL;
    }
    for (int k = 0; k < all[i].ndef; k++) {
      frames_free(&w[k]);
      if (!f[k]) continue;
      figure_free(f[k]);
      if (b->n == b->cap) b->v = realloc(b->v, (size_t)(b->cap = 2 * b->cap + 64) * sizeof *b->v);
      b->v[b->n].x = all[i].x;
      b->v[b->n++].def = all[i].def[k];
    }
  }
  free(e);
  free(cell);
  free(all);
  return b;
}

/* Returns 1 if the goal was proved, possibly with auxiliary points. The answer depends on the seed
 * but not on the number of threads.
 *
 * The search is a sequence of episodes. The first works on the figure as given. Each of the others
 * adds one conspicuous point for good and collects by-products about the enlarged figure; it lasts
 * as long as they keep coming. What it learns about the original figure outlives it. */
int search_solve(const problem *p, const search_options *o, search_result *r) {
  memset(r, 0, sizeof *r);
  pthread_once(&menu_once, menu_init);
  r->extended = *p;
  uint64_t rng = o->seed;
  figure *first = NULL;
  for (int tries = 0; tries < 10 && !first; tries++) {
    if (o->picture && tries < 3 && sketch_near(p, o->picture, r->pts, NEARBY, &rng)) {
      if (p->has_goal && !fact_holds(&p->goal, r->pts, 1e-7)) return 0; /* not true there */
    } else if (!sketch_problem(p, r->pts, &rng, 5000, 20)) {
      return 0;
    }
    first = figure_new(p->npt, o->use, o->seed);
    if (!figure_load(first, p, r->pts)) figure_free(first), first = NULL;
  }
  if (!first) return 0;
  r->drawn = 1;
  job *all = calloc(1, sizeof *all), *j = calloc(1, sizeof *j); /* the whole search, one episode */
  all->o = j->o = o;
  all->start = j->start = now();
  all->from.p = *p;
  memcpy(all->from.pts, r->pts, sizeof r->pts);
  all->base = first;
  r->solved = figure_close(all->base, &p->goal, 200) && !all->base->bad;
  if (!r->solved && o->attempts > 0) frames_set(&all->frame, all->base);

  drawing *out = malloc(sizeof *out);
  ballot *list = NULL;
  int over = 0, own = -1; /* the drawing with the last episode's own point */
  for (int episode = 0; !r->solved && !over && r->attempts < o->attempts; episode++) {
    j->from = all->from;
    if (episode && p->npt + 1 < MAXP) {
      if (!list) list = nominate(&all->from, all->base, stream(o->seed, 1, 0));
      if (episode <= list->n) {
        put_point(&j->from, list->v[episode - 1].x, &list->v[episode - 1].def);
      } else {
        uint64_t draw = stream(o->seed, 2, (uint64_t)episode);
        propose(&j->from.p, j->from.pts, &draw, 8 * o->contest, 0);
      }
    }
    j->base = figure_extend(all->base, &j->from);
    r->solved = figure_close(j->base, &p->goal, 200) && !j->base->bad;
    frames_set(&j->frame, j->base);
    long left = EPISODE;
    int quiet = 0;
    for (int stay = 0; !r->solved && !over && left > 0;) {
      j->first = r->attempts;
      j->last = j->first + BATCH < o->attempts ? j->first + BATCH : o->attempts;
      const long hit = run_batch(j);
      if (hit >= 0) {
        r->attempts = hit + 1;
        r->solved = 1;
        setup(j, hit, keep(j));
        for (int i = 0; i < BATCH; i++) figure_free(j->useful[i]), j->useful[i] = NULL;
        break;
      }
      r->attempts = j->last;
      left -= BATCH;
      const int learned = learn(j);
      r->porisms += learned;
      quiet = learned ? 0 : quiet + 1;
      if (learned) r->solved = figure_knows(j->base, &p->goal) && !j->base->bad;
      if (left <= 0 && stay < STAY && quiet < EPISODE / BATCH / 2) stay++, left += EPISODE;
      over = r->attempts >= o->attempts || (o->seconds > 0 && now() - j->start > o->seconds);
    }
    if (episode && (r->solved || j->nkept)) { /* the episode's own point comes first */
      drawing *d = keep(j);
      memmove(j->kept + 1, j->kept, (size_t)(j->nkept - 1) * sizeof *j->kept);
      j->kept[0] = d;
      *d = j->from;
    }
    if (r->solved) {
      if (episode) own = all->nkept;
      for (int i = 0; i < j->nkept; i++) *keep(all) = *j->kept[i];
    } else if (j->nkept) {
      const int worth = figure_gain(all->base, &all->frame, j->base, 0);
      const task t = {&all->from, all->base, NULL, all, worth};
      if (worth && distil(&t, j->kept, j->nkept, episode ? 0 : -1, o->use, out)) {
        *keep(all) = *out;
        figure_gain(all->base, &all->frame, j->base, 1);
        figure_close(all->base, NULL, 200);
        frames_set(&all->frame, all->base);
        r->solved = figure_knows(all->base, &p->goal);
      }
    }
    forget(j);
    figure_free(j->base);
    j->base = NULL;
    r->episodes = episode + 1;
  }
  if (r->solved && all->nkept) {
    figure *start = figure_new(p->npt, o->use, o->seed);
    figure_load(start, p, all->from.pts);
    figure_close(start, NULL, 200);
    const task t = {&all->from, start, &p->goal, NULL, 0};
    r->solved = distil(&t, all->kept, all->nkept, own, o->use, out);
    figure_free(start);
    if (r->solved) {
      r->extended = out->p;
      memcpy(r->pts, out->pts, sizeof r->pts);
      r->extra = out->p.npt - p->npt;
    }
  }
  r->seconds = now() - all->start;
  forget(all);
  figure_free(all->base);
  frames_free(&all->frame);
  frames_free(&j->frame);
  free(all->kept);
  free(j->kept);
  free(all);
  free(j);
  free(out);
  if (list) free(list->v);
  free(list);
  return r->solved;
}
