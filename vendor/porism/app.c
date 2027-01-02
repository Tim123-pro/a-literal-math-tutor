/* Math Path Tutor's way into porism (ours, not part of porism; the files in engine/ are porism's, unchanged).
 *
 * porism draws a figure from constructions with at most two conditions per point, so a figure given by a list of facts
 * would first have to be rewritten as constructions, and a fact that does not fit would be lost. The app already has
 * the figure: a picture that exact_check.py built from the problem's own construction. So here the points are simply
 * placed where that picture has them, and every given is handed to the engine as it stands. Nothing is redrawn.
 *
 *   clause_facts    of the figure's own points: the givens (all on the first points), not what a construction grants
 *   sketch_near     the same picture again
 *   sketch_problem  never: the engine may not draw a figure of its own
 *
 * New points are still porism's: it constructs and draws them from its own table of constructions.
 * This file includes figure.c and search.c, because those two calls are theirs; compile it instead of them. */
#include <stdlib.h>
#include <string.h>

#include "porism.h"

enum { PER = 15, MAXG = 15 * MAXP };
static struct { int own, n; fact given[MAXG]; } app;

static int app_clause_facts(const problem *p, int k, fact *out, int max) {
  if (k >= app.own) return clause_facts(p, k, out, max);
  int n = 0;
  for (int i = k * PER; i < app.n && i < (k + 1) * PER && n < max; i++) out[n++] = app.given[i];
  return n;
}
static int app_near(const problem *p, const vec *from, vec *to, double far, uint64_t *rng) {
  (void)far, (void)rng;
  memcpy(to, from, (size_t)p->npt * sizeof *to);
  return 1;
}
static int app_never(const problem *p, vec *at, uint64_t *rng, int tries, int wanted) {
  (void)p, (void)at, (void)rng, (void)tries, (void)wanted;
  return 0;
}

#define clause_facts app_clause_facts
#include "figure.c"
#define sketch_near app_near
#define sketch_problem app_never
#define V V_search
#include "search.c"
#undef clause_facts
#undef sketch_near
#undef sketch_problem

#define EXPORT(name) __attribute__((export_name(#name)))

static char *say(const char *status, const char *message) {
  strbuf b = {0};
  sb_put(&b, "{\"status\":\"%s\",\"message\":\"", status);
  for (const char *s = message; *s; s++) sb_put(&b, *s == '"' || *s == '\\' ? "\\%c" : "%c", *s);
  sb_put(&b, "\"}");
  return b.s;
}

static long weight_of(const figure *f, const proof *r) {
  long n = 1000L * r->nstep;
  for (int i = 0; i < r->nstep; i++)
    for (int j = 0; j < f->steps.v[r->id[i]].nprem; j++) n += r->prem[i][j].n;
  return n;
}

/* points: "a b c"; givens: "coll a b c;perp a b c d"; goal: one fact; xy: x and y of every point.
 * JSON: status proved | open | false | error, attempts, auxiliary (porism's clauses), proof. */
EXPORT(app_solve)
char *app_solve(const char *points, const char *givens, const char *goal, const double *xy, int attempts, double seconds,
                int drafts, int seed, int use) {
  static int ready;
  if (!ready++) porism_init();
  char err[256] = "";
  const size_t room = strlen(points) * 8 + 64;
  size_t longest = strlen(goal);
  if (strlen(givens) > longest) longest = strlen(givens);
  char *text = malloc(room + longest + 8);
  size_t n = 0;
  for (const char *s = points; *s;) { /* every point is free: "a = free a; b = free b ?" */
    const size_t len = strcspn(s, " ");
    if (len) n += (size_t)sprintf(text + n, "%s%.*s = free %.*s", n ? "; " : "", (int)len, s, (int)len, s);
    s += len;
    while (*s == ' ') s++;
  }
  n += (size_t)sprintf(text + n, " ? ");
  problem *p = malloc(sizeof *p);
  app.own = app.n = 0;
  for (const char *s = givens; *s;) {
    const size_t len = strcspn(s, ";");
    if (len) {
      memcpy(text + n, s, len);
      text[n + len] = 0;
      if (!problem_parse(p, "given", text, err, sizeof err)) return free(p), free(text), say("error", err);
      if (app.n == MAXG || app.n == PER * p->npt) return free(p), free(text), say("error", "too many givens");
      app.given[app.n++] = p->goal;
    }
    s += len + (s[len] == ';');
  }
  strcpy(text + n, goal);
  const int ok = problem_parse(p, "figure", text, err, sizeof err);
  free(text);
  if (!ok) return free(p), say("error", err);
  for (int k = 0; k < p->nclause; k++) { /* three arguments: a second construction of the point may be tried */
    call *c = &p->cl[k].calls[0];
    c->narg = 3;
    c->arg[0] = c->arg[1] = c->arg[2] = p->cl[k].pt[0];
  }
  app.own = p->nclause;
  vec at[MAXP];
  memcpy(at, xy, (size_t)p->npt * sizeof(vec));
  uint64_t rng = (uint64_t)seed;
  sketch_upright(at, p->npt, &rng);
  for (int i = 0; i < app.n; i++)
    if (!fact_holds(&app.given[i], at, 1e-7)) return free(p), say("error", "a given is false in the picture");

  search_options o = {0};
  o.picture = at;
  o.use = use;
  o.points = 4;
  o.contest = attempts < 256 ? 8 : 64;
  o.attempts = attempts;
  o.seconds = seconds;
  o.threads = 1;
  o.seed = (uint64_t)seed;
  search_result *r = malloc(sizeof *r);
  search_solve(p, &o, r);
  strbuf b = {0}, best = {0};
  sb_put(&b, "{\"status\":\"%s\",\"attempts\":%ld,\"auxiliary\":[", r->solved ? "proved" : r->drawn ? "open" : "false", r->attempts);
  char line[1024];
  for (int k = p->nclause; r->solved && k < r->extended.nclause; k++) {
    clause_print(&r->extended, k, line, sizeof line);
    sb_put(&b, "%s\"%s\"", k > p->nclause ? "," : "", line);
  }
  sb_put(&b, "]");
  long top = 0;
  for (int i = 0; r->solved && i < drafts; i++) {
    figure *f = figure_new(r->extended.npt, use, 1 + (uint64_t)i);
    f->recording = 1;
    figure_load(f, &r->extended, r->pts);
    if (figure_close(f, &p->goal, 200) && !f->bad) {
      proof *q = proof_find(f, &p->goal);
      if (q) {
        const long w = weight_of(f, q);
        if (!best.n || w < top) {
          top = w;
          sb_free(&best);
          proof_json(&best, &r->extended, f, q);
        }
        proof_free(q, f);
      }
    }
    figure_free(f);
  }
  if (best.n) sb_put(&b, ",\"proof\":%s", best.s);
  sb_free(&best);
  sb_put(&b, "}");
  free(r);
  free(p);
  return b.s;
}

#ifdef __wasm__
EXPORT(alloc) void *alloc(int size) { return malloc((size_t)size); }
EXPORT(release) void release(void *p) { free(p); }
#endif
