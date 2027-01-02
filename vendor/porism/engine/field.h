/* Arithmetic in F_p with p = 2^61 - 1.
 *
 * Porism never compares symbolic expressions. Every unknown (the direction of a line, the
 * logarithm of a length) carries a random element of this field, chosen so that it satisfies
 * every equation known so far. Two expressions are provably equal exactly when they are equal
 * at a random solution, up to a failure probability of about 2^-61 per comparison. Proofs are
 * re-checked afterwards with exact rational arithmetic, so a collision could waste time but
 * cannot produce a wrong proof.
 */
#ifndef PORISM_FIELD_H
#define PORISM_FIELD_H

#include <stdint.h>

typedef uint64_t fe;

#define FE_P ((fe)0x1FFFFFFFFFFFFFFFull)

static inline fe fe_add(fe a, fe b) {
  fe s = a + b;
  return s >= FE_P ? s - FE_P : s;
}

static inline fe fe_sub(fe a, fe b) { return a >= b ? a - b : a + FE_P - b; }

static inline fe fe_neg(fe a) { return a ? FE_P - a : 0; }

static inline fe fe_mul(fe a, fe b) {
#ifndef __SIZEOF_INT128__
  /* No 128-bit product here: split into 32-bit halves and use 2^61 = 1 (mod p). */
  uint64_t a0 = (uint32_t)a, a1 = a >> 32, b0 = (uint32_t)b, b1 = b >> 32;
  uint64_t lo = a0 * b0, mid = a1 * b0 + (lo >> 32), mid2 = a0 * b1 + (uint32_t)mid;
  uint64_t low = (mid2 << 32) | (uint32_t)lo;
  uint64_t high = a1 * b1 + (mid >> 32) + (mid2 >> 32);
  uint64_t r = (low & FE_P) + ((low >> 61) | (high << 3));
#else
  unsigned __int128 t = (unsigned __int128)a * b;
  uint64_t r = ((uint64_t)t & FE_P) + (uint64_t)(t >> 61);
#endif
  r = (r & FE_P) + (r >> 61);
  return r >= FE_P ? r - FE_P : r;
}

static inline fe fe_pow(fe a, uint64_t e) {
  fe r = 1;
  while (e) {
    if (e & 1) r = fe_mul(r, a);
    a = fe_mul(a, a);
    e >>= 1;
  }
  return r;
}

static inline fe fe_inv(fe a) { return fe_pow(a, FE_P - 2); }

static inline fe fe_int(int64_t x) {
  return x >= 0 ? (fe)x % FE_P : fe_neg((fe)(-x) % FE_P);
}

static inline fe fe_frac(int64_t n, int64_t d) {
  return d == 1 ? fe_int(n) : fe_mul(fe_int(n), fe_inv(fe_int(d)));
}

/* c * a for the small integer coefficients that geometric equations have */
static inline fe fe_scale(fe a, int c) {
  switch (c) {
    case 1: return a;
    case -1: return fe_neg(a);
    case 2: return fe_add(a, a);
    case -2: return fe_neg(fe_add(a, a));
    default: return fe_mul(a, fe_int(c));
  }
}

/* Recover the rational n/d with small |n|, d from its image in F_p (lattice reduction in
 * dimension two, i.e. the extended Euclidean algorithm stopped half way). */
static inline int fe_to_frac(fe a, int64_t *n, int64_t *d) {
  int64_t r0 = (int64_t)FE_P, r1 = (int64_t)a, t0 = 0, t1 = 1;
  const int64_t bound = 1000000000;
  while (r1 > bound) {
    int64_t q = r0 / r1, r2 = r0 - q * r1, t2 = t0 - q * t1;
    r0 = r1; r1 = r2; t0 = t1; t1 = t2;
  }
  if (t1 < 0) { r1 = -r1; t1 = -t1; }
  if (t1 == 0 || t1 > bound) return 0;
  *n = r1;
  *d = t1;
  return 1;
}

static inline uint64_t mix64(uint64_t *s) {
  uint64_t z = (*s += 0x9E3779B97F4A7C15ull);
  z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
  z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
  return z ^ (z >> 31);
}

static inline fe fe_random(uint64_t *s) {
  fe r;
  do r = mix64(s) >> 3; while (r >= FE_P || r == 0);
  return r;
}

#endif
