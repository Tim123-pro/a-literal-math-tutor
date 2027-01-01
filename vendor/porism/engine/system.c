/* Systems of homogeneous linear equations over F_p, kept solved.
 *
 * The solution space is stored as one random solution x and a basis of directions. A relation
 * follows from the equations exactly when it vanishes on x (up to a 2^-61 chance), which costs a
 * few additions. Adding an equation that does not follow moves x and drops one direction.
 */
#include <stdlib.h>
#include <string.h>

#include "porism.h"

void sys_init(linsys *s, int cap) {
  s->nv = s->nf = 0;
  s->cap = cap;
  s->x = calloc((size_t)cap, sizeof(fe));
  s->basis = malloc((size_t)cap * (size_t)cap * sizeof(fe)); /* sys_grow clears what it uses */
  s->nz = calloc((size_t)cap, sizeof(int32_t));
}

void sys_free(linsys *s) {
  free(s->x);
  free(s->basis);
  free(s->nz);
}

void sys_copy(linsys *dst, const linsys *src) {
  size_t cap = (size_t)src->cap;
  dst->nv = src->nv;
  dst->nf = src->nf;
  memcpy(dst->x, src->x, (size_t)src->nv * sizeof(fe));
  memcpy(dst->nz, src->nz, (size_t)src->nf * sizeof(int32_t));
  if (dst->cap == src->cap)
    for (size_t v = 0; v < (size_t)src->nv; v++)
      memcpy(dst->basis + v * cap, src->basis + v * cap, (size_t)src->nf * sizeof(fe));
  else
    for (size_t v = 0; v < (size_t)src->nv; v++)
      memcpy(dst->basis + v * (size_t)dst->cap, src->basis + v * cap,
             (size_t)src->nf * sizeof(fe));
}

/* New variables are unconstrained: a random value and a direction of their own. */
void sys_grow(linsys *s, int nv, uint64_t *rng) {
  size_t cap = (size_t)s->cap;
  for (int v = s->nv; v < nv; v++) {
    fe *row = s->basis + (size_t)v * cap;
    memset(row, 0, (size_t)(s->nf + 1) * sizeof(fe));
    for (int w = 0; w < v; w++) s->basis[(size_t)w * cap + (size_t)s->nf] = 0;
    row[s->nf] = 1;
    s->nz[s->nf] = 1;
    s->nf++;
    s->x[v] = fe_random(rng);
    s->nv = v + 1;
  }
}

fe sys_eval(const linsys *s, const rel *r) {
  fe sum = 0;
  for (int i = 0; i < r->n; i++) sum = fe_add(sum, fe_scale(s->x[r->t[i].v], r->t[i].c));
  return sum;
}

/* Intersect the solution space with the hyperplane whose gradient along each direction is g and on
 * which x is off by `value`. */
static void cut(linsys *s, const fe *g, fe value) {
  const size_t cap = (size_t)s->cap;
  const int nf = s->nf;
  int16_t idx[MAXV];
  int m = 0, piv = -1;
  for (int k = 0; k < nf; k++)
    if (g[k]) {
      idx[m++] = (int16_t)k;
      if (piv < 0 || s->nz[k] < s->nz[piv]) piv = k;
    }
  if (piv < 0) return; /* contradiction: cannot happen for a relation that is true */
  const fe inv = fe_inv(g[piv]);
  for (int v = 0; v < s->nv; v++) {
    fe *row = s->basis + (size_t)v * cap;
    if (!row[piv]) continue;
    const fe f = fe_mul(row[piv], inv);
    for (int i = 0; i < m; i++) {
      const int k = idx[i];
      const fe old = row[k], now = fe_sub(old, fe_mul(f, g[k]));
      row[k] = now;
      s->nz[k] += (now != 0) - (old != 0);
    }
    s->x[v] = fe_sub(s->x[v], fe_mul(f, value));
  }
  /* column piv is now zero: replace it by the last one */
  const int last = nf - 1;
  if (piv != last) {
    for (int v = 0; v < s->nv; v++) {
      fe *row = s->basis + (size_t)v * cap;
      row[piv] = row[last];
      row[last] = 0;
    }
    s->nz[piv] = s->nz[last];
  }
  s->nf = last;
}

void sys_add(linsys *s, const rel *r, fe value) {
  fe g[MAXV];
  memset(g, 0, (size_t)s->nf * sizeof(fe));
  for (int i = 0; i < r->n; i++) {
    const fe *row = s->basis + (size_t)r->t[i].v * (size_t)s->cap;
    const int c = r->t[i].c;
    for (int k = 0; k < s->nf; k++)
      if (row[k]) g[k] = fe_add(g[k], fe_scale(row[k], c));
  }
  cut(s, g, value);
}

/* ---------- comparing a system with a larger one ---------- */

/* Reduce `row` by the rows already in echelon form; returns its pivot column, or -1. */
static int echelon(const fe *rows, const int16_t *lead, int n, int width, fe *row, int tail) {
  for (int i = 0; i < n; i++) {
    const fe c = row[lead[i]];
    if (!c) continue;
    const fe *r = rows + (size_t)i * (size_t)(width + tail);
    for (int k = 0; k < width + tail; k++)
      if (r[k]) row[k] = fe_sub(row[k], fe_mul(c, r[k]));
  }
  for (int k = 0; k < width; k++)
    if (row[k]) {
      const fe inv = fe_inv(row[k]);
      for (int j = 0; j < width + tail; j++)
        if (row[j]) row[j] = fe_mul(row[j], inv);
      return k;
    }
  return -1;
}

/* Variables whose values determine a solution, one per direction of the basis. */
int sys_frame(const linsys *s, int16_t *frame) {
  int n = 0;
  fe *rows = malloc((size_t)(s->nf + 1) * (size_t)(s->nf + 1) * sizeof(fe));
  int16_t lead[MAXV];
  for (int v = 0; v < s->nv && n < s->nf; v++) {
    fe *row = rows + (size_t)n * (size_t)s->nf;
    memcpy(row, s->basis + (size_t)v * (size_t)s->cap, (size_t)s->nf * sizeof(fe));
    const int k = echelon(rows, lead, n, s->nf, row, 0);
    if (k < 0) continue;
    lead[n] = (int16_t)k;
    frame[n++] = (int16_t)v;
  }
  free(rows);
  return n;
}

/* `big` knows everything `s` knows and has more variables. How many independent relations does it
 * hold between the variables of `s` that do not follow from `s`? With `learn`, add them. */
int sys_gain(linsys *s, const int16_t *frame, const linsys *big, int learn) {
  const int n = s->nf, width = big->nf, tail = learn ? n : 0;
  if (!n) return 0;
  const size_t stride = (size_t)(width + tail);
  fe *rows = calloc((size_t)(n + 1) * (stride + 1), sizeof(fe));
  int16_t lead[MAXV];
  int rank = 0, gain = 0;
  for (int i = 0; i < n; i++) {
    fe *row = rows + (size_t)rank * stride;
    memset(row, 0, stride * sizeof(fe));
    memcpy(row, big->basis + (size_t)frame[i] * (size_t)big->cap, (size_t)width * sizeof(fe));
    if (learn) row[width + i] = 1;
    const int k = echelon(rows, lead, rank, width, row, tail);
    if (k >= 0) {
      lead[rank++] = (int16_t)k;
      continue;
    }
    gain++;
    if (!learn) continue;
    /* a combination w of the frame that is constant on every solution of `big` */
    fe g[MAXV], value = 0;
    memset(g, 0, (size_t)s->nf * sizeof(fe));
    for (int j = 0; j < n; j++) {
      const fe w = row[width + j];
      if (!w) continue;
      const fe *b = s->basis + (size_t)frame[j] * (size_t)s->cap;
      for (int c = 0; c < s->nf; c++)
        if (b[c]) g[c] = fe_add(g[c], fe_mul(w, b[c]));
      value = fe_add(value, fe_mul(w, fe_sub(s->x[frame[j]], big->x[frame[j]])));
    }
    cut(s, g, value);
  }
  free(rows);
  return gain;
}
