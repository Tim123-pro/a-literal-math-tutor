/* From a closed figure back to a proof.
 *
 * While recording, the closure keeps every step it could make at each level, including redundant
 * ones, so there are usually many ways to derive a relation. A premise is certified by writing it
 * as a rational combination of conclusions from lower levels. Among the possible combinations we
 * look for one whose complete ancestry is small, by exchanging elements of the basis, and then try
 * to delete steps from the finished proof.
 */
#include <stdlib.h>
#include <string.h>

#include "porism.h"

typedef struct {
  int n;
  int *at;
  fe *c;
} sparse;

typedef struct {
  int nv, rank, nitem;
  int *item;      /* basis row -> step */
  int *pivot;
  fe *row, *comb; /* rank x nv, rank x rank (lower triangular) */
  int ncirc;
  int *circ_step; /* steps that depend on the basis, */
  sparse *circ;   /* and how */
} pool;

typedef struct {
  const figure *f;
  int words;
  pool sys[NSYS];
  uint64_t *anc;  /* ancestors of each step, itself included */
  uint8_t *ready;
  combo **cert;   /* chosen certificate of each premise */
  const uint8_t *allowed;
  int greedy;     /* 0: skip the exchange search */
} prover;

static int level_of(const prover *p, int step) { return p->f->steps.v[step].level; }

/* ---------- linear algebra ---------- */

/* Write r over the basis rows whose level is below `limit`. coef gets one entry per row. */
static int reduce(const pool *q, const prover *p, const rel *r, int limit, fe *vec_, fe *coef) {
  memset(vec_, 0, (size_t)q->nv * sizeof(fe));
  for (int i = 0; i < r->n; i++) vec_[r->t[i].v] = fe_int(r->t[i].c);
  memset(coef, 0, (size_t)(q->rank + 1) * sizeof(fe));
  for (int k = 0; k < q->rank; k++) {
    if (level_of(p, q->item[k]) >= limit) continue;
    const fe c = vec_[q->pivot[k]];
    if (!c) continue;
    const fe *row = q->row + (size_t)k * (size_t)q->nv;
    for (int v = 0; v < q->nv; v++)
      if (row[v]) vec_[v] = fe_sub(vec_[v], fe_mul(c, row[v]));
    const fe *comb = q->comb + (size_t)k * (size_t)q->nv;
    for (int j = 0; j <= k; j++)
      if (comb[j]) coef[j] = fe_add(coef[j], fe_mul(c, comb[j]));
  }
  for (int v = 0; v < q->nv; v++)
    if (vec_[v]) return 0;
  return 1;
}

static sparse compress(const fe *coef, int n) {
  sparse s = {0, NULL, NULL};
  for (int i = 0; i < n; i++) s.n += coef[i] != 0;
  s.at = malloc((size_t)(s.n + 1) * sizeof(int));
  s.c = malloc((size_t)(s.n + 1) * sizeof(fe));
  for (int i = 0, k = 0; i < n; i++)
    if (coef[i]) s.at[k] = i, s.c[k++] = coef[i];
  return s;
}

static _Thread_local const figure *order_figure;
static int by_level(const void *a, const void *b) {
  const step *x = &order_figure->steps.v[*(const int *)a], *y = &order_figure->steps.v[*(const int *)b];
  if (x->level != y->level) return x->level - y->level;
  const int cx = 8 * x->nprem + x->concl.n, cy = 8 * y->nprem + y->concl.n;
  return cx != cy ? cx - cy : *(const int *)a - *(const int *)b;
}

static void pool_build(prover *p, int sys) {
  const figure *f = p->f;
  pool *q = &p->sys[sys];
  memset(q, 0, sizeof *q);
  q->nv = f->sys[sys].nv;
  int *order = malloc((size_t)(f->steps.n + 1) * sizeof(int)), n = 0;
  for (int i = 0; i < f->steps.n; i++)
    if (f->steps.v[i].concl.sys == sys && (!p->allowed || p->allowed[i])) order[n++] = i;
  order_figure = f;
  qsort(order, (size_t)n, sizeof(int), by_level);
  const size_t nv = (size_t)q->nv;
  q->item = malloc(nv * sizeof(int));
  q->pivot = malloc(nv * sizeof(int));
  q->row = malloc(nv * nv * sizeof(fe));
  q->comb = calloc(nv * nv, sizeof(fe));
  q->circ = malloc((size_t)(n + 1) * sizeof(sparse));
  q->circ_step = malloc((size_t)(n + 1) * sizeof(int));
  fe *v = malloc(nv * sizeof(fe)), *coef = malloc((nv + 1) * sizeof(fe));
  for (int i = 0; i < n; i++) {
    if (reduce(q, p, &f->steps.v[order[i]].concl, 1 << 30, v, coef)) {
      q->circ_step[q->ncirc] = order[i];
      q->circ[q->ncirc++] = compress(coef, q->rank);
      continue;
    }
    int piv = -1;
    for (int k = q->nv - 1; k >= 0 && piv < 0; k--)
      if (v[k]) piv = k;
    const fe inv = fe_inv(v[piv]);
    fe *row = q->row + (size_t)q->rank * nv, *comb = q->comb + (size_t)q->rank * nv;
    for (int k = 0; k < q->nv; k++) row[k] = fe_mul(v[k], inv);
    for (int j = 0; j < q->rank; j++) comb[j] = fe_neg(fe_mul(coef[j], inv));
    comb[q->rank] = inv;
    q->item[q->rank] = order[i];
    q->pivot[q->rank++] = piv;
  }
  free(v);
  free(coef);
  free(order);
}

static void pool_free(pool *q) {
  for (int i = 0; i < q->ncirc; i++) free(q->circ[i].at), free(q->circ[i].c);
  free(q->circ);
  free(q->circ_step);
  free(q->item);
  free(q->pivot);
  free(q->row);
  free(q->comb);
}

/* ---------- choosing certificates ---------- */

static void settle(prover *p, int step);

static int weight(const prover *p, const uint64_t *set) {
  int w = 0;
  for (int i = 0; i < p->words; i++) w += __builtin_popcountll(set[i]);
  return w;
}

/* A combination while it is being shortened. */
enum { LONGEST = 256 };
typedef struct {
  int n;
  int step[LONGEST];
  fe c[LONGEST];
} support;

/* weight of everything needed for a support, on top of `base` */
static int price(prover *p, const support *s, const uint64_t *base, uint64_t *tmp) {
  memcpy(tmp, base, (size_t)p->words * sizeof(uint64_t));
  for (int i = 0; i < s->n; i++) {
    settle(p, s->step[i]);
    const uint64_t *a = p->anc + (size_t)s->step[i] * (size_t)p->words;
    for (int w = 0; w < p->words; w++) tmp[w] |= a[w];
  }
  return weight(p, tmp);
}

/* s + alpha * (circuit), dropping zeros; 0 if it grows too long */
static int exchange(const pool *q, const support *s, int circ, int k, support *out) {
  const sparse *c = &q->circ[circ];
  fe mu = 0, lambda = 0;
  for (int i = 0; i < c->n; i++)
    if (q->item[c->at[i]] == s->step[k]) mu = c->c[i];
  if (!mu) return 0;
  lambda = s->c[k];
  const fe alpha = fe_mul(lambda, fe_inv(mu)); /* s = ... + alpha (e - sum mu_j b_j) */
  *out = *s;
  for (int i = 0; i < c->n; i++) {
    const int st = q->item[c->at[i]];
    int j = 0;
    while (j < out->n && out->step[j] != st) j++;
    if (j == out->n) {
      if (out->n == LONGEST) return 0;
      out->step[out->n] = st;
      out->c[out->n++] = 0;
    }
    out->c[j] = fe_sub(out->c[j], fe_mul(alpha, c->c[i]));
  }
  int j = 0;
  while (j < out->n && out->step[j] != q->circ_step[circ]) j++;
  if (j == out->n) {
    if (out->n == LONGEST) return 0;
    out->step[out->n] = q->circ_step[circ];
    out->c[out->n++] = 0;
  }
  out->c[j] = fe_add(out->c[j], alpha);
  int m = 0;
  for (int i = 0; i < out->n; i++)
    if (out->c[i]) out->step[m] = out->step[i], out->c[m++] = out->c[i];
  out->n = m;
  return 1;
}

static combo *certify(prover *p, const rel *r, int limit, uint64_t *base) {
  const pool *q = &p->sys[r->sys];
  fe *v = malloc((size_t)q->nv * sizeof(fe)), *coef = malloc((size_t)(q->nv + 1) * sizeof(fe));
  combo *out = NULL;
  if (reduce(q, p, r, limit, v, coef)) {
    support s, t;
    s.n = 0;
    int fits = 1;
    for (int k = 0; k < q->rank && fits; k++)
      if (coef[k]) {
        if (s.n == LONGEST) { fits = 0; break; }
        s.step[s.n] = q->item[k];
        s.c[s.n++] = coef[k];
      }
    if (fits) {
      uint64_t *tmp = malloc((size_t)p->words * sizeof(uint64_t));
      int best = price(p, &s, base, tmp);
      for (int improved = p->greedy; improved;) {
        improved = 0;
        support top = s;
        for (int e = 0; e < q->ncirc; e++) {
          if (q->circ[e].n > 8 || level_of(p, q->circ_step[e]) >= limit) continue;
          for (int k = 0; k < s.n; k++) {
            if (!exchange(q, &s, e, k, &t) || t.n > s.n + 3) continue;
            const int w = price(p, &t, base, tmp);
            if (w < best || (w == best && t.n < top.n)) {
              best = w;
              top = t;
              improved = 1;
            }
          }
        }
        s = top;
      }
      price(p, &s, base, tmp);
      memcpy(base, tmp, (size_t)p->words * sizeof(uint64_t));
      free(tmp);
      out = malloc(sizeof *out);
      out->n = s.n;
      out->c = malloc((size_t)(s.n + 1) * sizeof(coef_));
      for (int i = 0; i < s.n; i++) {
        out->c[i].step = s.step[i];
        if (!fe_to_frac(s.c[i], &out->c[i].num, &out->c[i].den)) out->n = -1;
      }
    }
  }
  free(v);
  free(coef);
  return out;
}

static void settle(prover *p, int id) {
  if (p->ready[id]) return;
  p->ready[id] = 1;
  const step *s = &p->f->steps.v[id];
  uint64_t *a = p->anc + (size_t)id * (size_t)p->words;
  memset(a, 0, (size_t)p->words * sizeof(uint64_t));
  a[id >> 6] |= 1ull << (id & 63);
  p->cert[id] = calloc((size_t)s->nprem + 1, sizeof(combo));
  for (int i = 0; i < s->nprem; i++) {
    combo *c = certify(p, &s->prem[i], s->level, a);
    if (c) {
      p->cert[id][i] = *c;
      free(c);
    } else {
      p->cert[id][i].n = -1;
    }
  }
}

/* ---------- assembling ---------- */

static void prover_init(prover *p, const figure *f, const uint8_t *allowed, int greedy) {
  memset(p, 0, sizeof *p);
  p->f = f;
  p->allowed = allowed;
  p->greedy = greedy;
  p->words = (f->steps.n + 63) / 64;
  p->anc = malloc((size_t)f->steps.n * (size_t)p->words * sizeof(uint64_t));
  p->ready = calloc((size_t)f->steps.n + 1, 1);
  p->cert = calloc((size_t)f->steps.n + 1, sizeof(combo *));
  for (int s = 0; s < NSYS; s++) pool_build(p, s);
}

static void prover_free(prover *p) {
  for (int s = 0; s < NSYS; s++) pool_free(&p->sys[s]);
  for (int i = 0; i < p->f->steps.n; i++)
    if (p->cert[i]) {
      for (int j = 0; j < p->f->steps.v[i].nprem; j++) free(p->cert[i][j].c);
      free(p->cert[i]);
    }
  free(p->cert);
  free(p->ready);
  free(p->anc);
}

static proof *assemble(prover *p, const fact *goal) {
  const figure *f = p->f;
  proof *r = calloc(1, sizeof *r);
  r->ngoal = fact_rels(f, goal, r->goal);
  uint64_t *all = calloc((size_t)p->words, sizeof(uint64_t));
  int ok = 1;
  for (int i = 0; i < r->ngoal; i++) {
    combo *c = certify(p, &r->goal[i], 1 << 30, all);
    if (!c || c->n < 0) ok = 0;
    if (c) r->cert[i] = *c;
    free(c);
  }
  r->id = malloc((size_t)(f->steps.n + 1) * sizeof(int));
  r->prem = calloc((size_t)f->steps.n + 1, sizeof(combo *));
  for (int i = 0; i < f->steps.n; i++)
    if (all[i >> 6] >> (i & 63) & 1) {
      const int np = f->steps.v[i].nprem;
      combo *c = calloc((size_t)np + 1, sizeof(combo));
      for (int j = 0; j < np; j++) {
        c[j] = p->cert[i][j];
        if (c[j].n < 0) ok = 0;
        else {
          c[j].c = malloc((size_t)(c[j].n + 1) * sizeof(coef_));
          memcpy(c[j].c, p->cert[i][j].c, (size_t)c[j].n * sizeof(coef_));
        }
      }
      r->prem[r->nstep] = c;
      r->id[r->nstep++] = i;
    }
  free(all);
  if (!ok) {
    proof_free(r, f);
    return NULL;
  }
  return r;
}

void proof_free(proof *p, const figure *f) {
  if (!p) return;
  for (int i = 0; i < p->nstep; i++) {
    for (int j = 0; j < f->steps.v[p->id[i]].nprem; j++)
      if (p->prem[i][j].n >= 0) free(p->prem[i][j].c);
    free(p->prem[i]);
  }
  for (int i = 0; i < p->ngoal; i++) free(p->cert[i].c);
  free(p->id);
  free(p->prem);
  free(p);
}

static proof *prove_within(const figure *f, const fact *goal, const uint8_t *allowed, int greedy) {
  prover p;
  prover_init(&p, f, allowed, greedy);
  proof *r = assemble(&p, goal);
  prover_free(&p);
  return r;
}

/* The figure must have been closed while recording. */
proof *proof_find(figure *f, const fact *goal) {
  proof *best = prove_within(f, goal, NULL, 1);
  if (!best) return NULL;
  uint8_t *allowed = calloc((size_t)f->steps.n + 1, 1);
  for (int again = 1; again;) {
    again = 0;
    for (int i = best->nstep - 1; i >= 0; i--) {
      if (i >= best->nstep) continue;
      memset(allowed, 0, (size_t)f->steps.n);
      for (int j = 0; j < best->nstep; j++) allowed[best->id[j]] = j != i;
      proof *r = prove_within(f, goal, allowed, 1);
      if (r && r->nstep < best->nstep) {
        proof_free(best, f);
        best = r;
        again = 1;
      } else {
        proof_free(r, f);
      }
    }
  }
  free(allowed);
  return best;
}

/* ---------- JSON ---------- */

static const char *const sys_name[NSYS] = {"dir", "log", "len", "sqr"};

static void put_rel(strbuf *b, const problem *p, const rel *r) {
  static const int prime[NCONST] = {2, 3, 5, 7};
  sb_put(b, "{\"sys\":\"%s\",\"terms\":[", sys_name[r->sys]);
  for (int i = 0; i < r->n; i++) {
    const int v = r->t[i].v;
    if (v < NCONST) {
      sb_put(b, "%s[%d,%d]", i ? "," : "", r->t[i].c, r->sys == DIR ? 1 : prime[v]);
      continue;
    }
    int j = 1;
    while ((j + 1) * j / 2 <= v - NCONST) j++;
    sb_put(b, "%s[%d,\"%s\",\"%s\"]", i ? "," : "", r->t[i].c, p->pt[v - NCONST - j * (j - 1) / 2], p->pt[j]);
  }
  sb_put(b, "]}");
}

static void put_combo(strbuf *b, const combo *c, const int *index) {
  sb_put(b, "[");
  for (int i = 0; i < c->n; i++)
    sb_put(b, "%s[%d,%lld,%lld]", i ? "," : "", index[c->c[i].step], (long long)c->c[i].num,
           (long long)c->c[i].den);
  sb_put(b, "]");
}

void proof_json(strbuf *b, const problem *p, const figure *f, const proof *r) {
  char text[8192];
  int *index = malloc((size_t)(f->steps.n + 1) * sizeof(int));
  for (int i = 0; i < r->nstep; i++) index[r->id[i]] = i;
  problem_print(p, 1, text, sizeof text);
  sb_put(b, "{\"name\":\"%s\",\"problem\":\"%s\",\"points\":{", p->name, text);
  for (int i = 0; i < f->n; i++)
    sb_put(b, "%s\"%s\":[%.17g,%.17g]", i ? "," : "", p->pt[i], f->pt[i].x, f->pt[i].y);
  sb_put(b, "},\"steps\":[");
  for (int i = 0; i < r->nstep; i++) {
    const step *s = &f->steps.v[r->id[i]];
    sb_put(b, "%s\n{\"rule\":\"%s\",\"level\":%d,\"points\":[", i ? "," : "", rule_name[s->rule], s->level);
    for (int j = 0; j < s->npt; j++) {
      const int q = s->pt[j];
      const int number = (s->rule == R_SCALE && j >= 4) || (s->rule == R_STEWART && j >= 4) ||
                         (s->rule == R_CEVA && j == 8) || (s->rule == R_SAME && j == 5) || q >= f->n;
      int special = 0; /* the constants of the law of sines follow a 255 */
      if (s->rule == R_SINES || s->rule == R_ARCSINE || (s->rule == R_CEVA && j > 8))
        special = s->pt[j - j % 3] == 255;
      if (number || special) sb_put(b, "%s%d", j ? "," : "", q);
      else sb_put(b, "%s\"%s\"", j ? "," : "", p->pt[q]);
    }
    sb_put(b, "],\"premises\":[");
    for (int j = 0; j < s->nprem; j++) {
      sb_put(b, "%s{\"claim\":", j ? "," : "");
      put_rel(b, p, &s->prem[j]);
      sb_put(b, ",\"from\":");
      put_combo(b, &r->prem[i][j], index);
      sb_put(b, "}");
    }
    sb_put(b, "],\"claim\":");
    put_rel(b, p, &s->concl);
    sb_put(b, "}");
  }
  sb_put(b, "],\"goal\":[");
  for (int i = 0; i < r->ngoal; i++) {
    sb_put(b, "%s{\"claim\":", i ? "," : "");
    put_rel(b, p, &r->goal[i]);
    sb_put(b, ",\"from\":");
    put_combo(b, &r->cert[i], index);
    sb_put(b, "}");
  }
  sb_put(b, "]}");
  free(index);
}
