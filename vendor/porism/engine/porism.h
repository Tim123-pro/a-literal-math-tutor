/* Porism: a deductive engine for Euclidean plane geometry.
 *
 * A figure is described by four families of unknowns, one unknown of each kind per pair of
 * points: the direction of the line (modulo 180 degrees), the logarithm of the length, the
 * length itself, and its square. In each family the facts of geometry that matter are linear
 * equations, so the state of knowledge about a figure is four systems of linear equations. A rule
 * is a bridge: it reads relations that follow from the systems and adds a new equation to one.
 *
 *   numbers propose       a floating-point diagram lists what could be true
 *   fingerprints decide   a random solution over F_p tells what already follows (field.h)
 *   rationals certify     the proof carries exact coefficients (proof.c, checked elsewhere)
 */
#ifndef PORISM_H
#define PORISM_H

#include <stddef.h>
#include <stdint.h>

#include "field.h"

enum {
  MAXP = 64,   /* points in a figure */
  MAXT = 28,   /* terms in one relation */
  MAXPT = 96,  /* points named by one step of a proof */
  NCONST = 4,  /* leading variables of every system that stand for constants */
  MAXV = NCONST + MAXP * (MAXP - 1) / 2,
  NAMELEN = 12
};

/* The four systems. Constants: in DIR, variable 0 is one degree; in LOG, variables 0-3 are
 * log 2, log 3, log 5, log 7. LEN and SQR are homogeneous. */
enum { DIR, LOG, LEN, SQR, NSYS };

typedef struct {
  int16_t v; /* variable */
  int32_t c; /* integer coefficient */
} term;

/* sum of c * v = 0 */
typedef struct {
  uint8_t sys, n;
  term t[MAXT];
} rel;

/* ---------- output buffer ---------- */

typedef struct {
  char *s;
  size_t n, cap;
} strbuf;

void sb_put(strbuf *b, const char *fmt, ...);
void sb_free(strbuf *b);

/* ---------- linear systems (system.c) ---------- */

typedef struct {
  int nv, nf;  /* variables, dimension of the solution space */
  int cap;     /* allocated variables; also the stride of `basis` */
  fe *x;       /* a random solution */
  fe *basis;   /* nv rows, nf columns: every solution is x + basis * t */
  int32_t *nz; /* nonzero entries in each column */
} linsys;

void sys_init(linsys *s, int cap);
void sys_free(linsys *s);
void sys_copy(linsys *dst, const linsys *src);
void sys_grow(linsys *s, int nv, uint64_t *rng);
fe sys_eval(const linsys *s, const rel *r);
void sys_add(linsys *s, const rel *r, fe value);
int sys_frame(const linsys *s, int16_t *frame);
int sys_gain(linsys *s, const int16_t *frame, const linsys *big, int learn);

/* ---------- rules ---------- */

typedef enum {
  R_GIVEN,      /* hypothesis of the problem */
  R_LINE,       /* three points on a line span one direction */
  R_CIRCLE,     /* equal inscribed angles: four points on a circle */
  R_ISOSCELES,  /* equal sides, equal base angles */
  R_BASE,       /* converse */
  R_CENTRE,     /* direction from a point of a circle to its centre */
  R_ONCIRCLE,   /* converse */
  R_KITE,       /* perpendicular bisector: any two of PA = PB, QA = QB, PQ perp. AB give the third */
  R_MEDIAN,     /* the midpoint of the hypotenuse is the centre */
  R_AA,         /* similar triangles */
  R_SAS,
  R_SSS,
  R_BISECTOR,   /* angle bisector theorem */
  R_RATIO,      /* converse */
  R_SPLIT,      /* one ratio on a line gives the others */
  R_THALES,     /* parallels cut proportional segments */
  R_PARALLEL,   /* converse */
  R_BETWEEN,    /* AM + MB = AB */
  R_STRAIGHT,   /* converse: equality in the triangle inequality */
  R_SCALE,      /* a rational ratio of lengths, carried from one system to another */
  R_PYTHAGORAS, /* PQ perp. AB gives PA^2 - PB^2 = QA^2 - QB^2 */
  R_ALTITUDE,   /* converse */
  R_STEWART,    /* squared distance to a point that divides a segment in a known ratio */
  R_PLACE,      /* converse: squared distances fix the place of a point on a line */
  R_POWER,      /* equal powers of a point, equal products */
  R_RADICAL,    /* converse */
  R_SINES,      /* law of sines around a cycle of triangles */
  R_ARCSINE,    /* equal sines: equal or supplementary angles */
  R_SAME,       /* two names for the intersection of two curves */
  R_CEVA,       /* equal angles cut in the same ratio of sines are cut at the same place */
  NRULE
} rule_id;

extern const char *const rule_name[NRULE];

/* What the engine may use. The first set is close to the engine of the AlphaGeometry paper; the
 * other two are extensions. */
enum {
  USE_BASE = 0,
  USE_SINES = 1,   /* law of sines over cycles of any length, and its converse */
  USE_SQUARES = 2, /* the SQR system */
  USE_ALL = 3
};

/* ---------- problems (problem.c) ---------- */

typedef struct {
  uint8_t def;      /* construction */
  uint8_t narg;
  uint8_t arg[12];  /* points, in the order of the definition */
  int16_t num;      /* numeric argument, for s_angle */
} call;

typedef struct {
  uint8_t npt, ncall;
  uint8_t pt[8];
  call calls[4];
  int fixed; /* coordinates are given */
  double fx[8], fy[8];
} clause;

typedef enum {
  P_COLL, P_PARA, P_PERP, P_CONG, P_EQANGLE, P_EQRATIO, P_CYCLIC, P_MIDP, P_SIMTRI, P_CONTRI,
  P_RCONST, P_ACONST, NPRED
} pred_id;

typedef struct {
  uint8_t pred, n;
  uint8_t p[12];
  int16_t num[2];
} fact;

typedef struct {
  char name[96];
  int npt, nclause;
  char pt[MAXP][NAMELEN];
  uint8_t owner[MAXP]; /* clause that creates the point */
  clause cl[MAXP];
  int has_goal;
  fact goal;
} problem;

int problem_parse(problem *p, const char *name, const char *text, char *err, size_t nerr);
int problem_print(const problem *p, int with_goal, char *out, size_t cap);
int clause_print(const problem *p, int k, char *out, size_t cap);
int clause_append(problem *p, const char *text, char *err, size_t nerr);
int call_facts(const call *q, fact *out, int max);
int clause_facts(const problem *p, int k, fact *out, int max);
int fact_print(const problem *p, const fact *f, char *out, size_t cap);
int problem_find(const problem *p, const char *name); /* index of a point, or -1 */

typedef struct {
  const char *name, *params, *made, *facts;
  int sketch;
} definition;

extern const definition definitions[];
extern const int ndefinitions;
int definition_find(const char *name, size_t len);
/* parameter positions: made[i] = 1 if parameter i is a new point; returns their number */
int definition_params(int def, uint8_t *made, int *has_number);

/* ---------- diagrams (sketch.c) ---------- */

typedef struct {
  double x, y;
} vec;

int sketch_clause(const problem *p, int k, vec *pts, uint64_t *rng);
int sketch_problem(const problem *p, vec *pts, uint64_t *rng, int tries, int wanted);
int sketch_loose(const problem *p, vec *pts, uint64_t *rng, int tries, int wanted);
int sketch_near(const problem *p, const vec *from, vec *to, double far, uint64_t *rng);
#define NEARBY 0.004 /* a move that ends the accidents of a picture, but does not change its order */
/* Gives a picture size one and directions that keep away from 0 = 180 degrees. */
void sketch_upright(vec *at, int n, uint64_t *rng);
int sketch_freedom(const problem *p, int k, const vec *pts);
int fact_holds(const fact *f, const vec *pts, double tol);
double sketch_quality(const vec *pts, int n);

/* ---------- a figure under a hand (board.c) ---------- */

typedef struct board board;

/* The figure of a text, at positions that may be rounded: x and y of every point in the order of
 * the text. NaN, or NULL for all of them, leaves the choice to the engine. Returns NULL, with a
 * message, if the figure cannot be drawn. */
board *board_open(const char *text, const double *xy, char *err, size_t nerr);
void board_close(board *b);
/* Where the points are; NaN if the construction has no solution now. */
void board_draw(board *b, vec *out);
/* In how many directions a hand can move the point while the points before it stay: 0, 1 or 2. */
int board_freedom(const board *b, int point);
/* Moves a point as near to `to` as its construction allows. */
void board_put(board *b, int point, vec to);
/* Moves a point there by moving what it depends on, as little as possible; 0 if that fails. */
int board_pull(board *b, int point, vec to);
/* Puts the points where another picture of the figure has them. Those that are NaN there keep to
 * their constructions, and to their choice where a construction has two solutions. */
void board_place(board *b, const vec *at);
/* Completes a picture of a text: every point goes where its construction wants it, and points that
 * are NaN get a place, one where the goal holds if there is one. Returns the number of points, or 0
 * if that is impossible. */
int board_complete(const char *text, vec *at);

/* ---------- the state of knowledge (figure.c, rules.c) ---------- */

/* Candidate facts. A diagram is scanned once and lists what is numerically true; the rules then
 * only ask which of these candidates already follow from the systems. */
typedef struct { uint8_t a, m, b, ok; } triple;                   /* collinear, m in the middle */
typedef struct { uint8_t a, b, c, d; int8_t k12, k13; } quad;      /* concyclic */
typedef struct { uint8_t o, a, b, flat; int8_t k; } vee;          /* OA = OB */
typedef struct { uint8_t o, a, b, c, flat; int8_t k; } hub;        /* OA = OB = OC, seen from A */
typedef struct { uint8_t p, q, a, b; } kite;                       /* PA = PB, QA = QB */
typedef struct { uint8_t p, q, a, b; int8_t s; } cross;            /* PQ perpendicular to AB */
typedef struct { uint8_t t[3], u[3]; int8_t sign, k0, k1; } twin;  /* similar triangles */
typedef struct { uint8_t a, b, c, d; int8_t k; } bisect;           /* D on BC, AD bisects A */
typedef struct { uint8_t t[3], u[3]; } trip2;                      /* two collinear triples */
typedef struct { uint8_t a, b, c, d, p, q; } gauge;                /* AB^2 : CD^2 = p : q */
typedef struct { uint8_t t[3], p, q, upto; } share;                /* AM : MB = p : q */
typedef struct { uint8_t i[4], j[4]; int8_t s; } power;            /* two equal powers */

#define LIST(T) struct { T *v; int n, cap; }

typedef struct {
  rel concl;
  uint8_t rule, npt, pt[MAXPT];
  uint8_t nprem;
  rel *prem;
  int level;
} step;

typedef struct {
  double smin, smid; /* the two smaller angles */
  uint8_t p[3];      /* vertices by increasing angle */
} shape;

typedef struct {
  int n;         /* points */
  int cap;       /* points allocated in the systems */
  int use;       /* USE_* */
  int recording; /* keep steps, and apply them level by level */
  uint64_t rng;
  vec pt[MAXP];
  uint8_t loc[MAXP]; /* first point at the same place; two names for one place are allowed */
  int phantoms;      /* points that share their place with an earlier one */
  double *val[NSYS]; /* the unknowns, measured on the diagram; directions in degrees */
  linsys sys[NSYS];
  LIST(triple) triples;
  LIST(quad) quads;
  LIST(vee) vees;
  LIST(hub) hubs;
  LIST(kite) kites;
  LIST(cross) crosses;
  LIST(shape) shapes; /* all triangles, sorted by smallest angle */
  LIST(twin) twins;
  LIST(bisect) bisects;
  LIST(trip2) thales;
  LIST(trip2) splits;
  LIST(gauge) gauges;
  LIST(share) shares;
  LIST(power) powers;
  LIST(step) steps; /* only when recording */
  int level;
  long added; /* equations added since creation */
  int bad;    /* relations that failed the numerical guard; must stay zero */
} figure;

extern int16_t pair_var[MAXP][MAXP]; /* variable of a pair of points; -1 on the diagonal */
void porism_init(void);

figure *figure_new(int cap, int use, uint64_t seed);
void figure_free(figure *f);
figure *figure_copy(const figure *f, int cap);
void figure_place(figure *f, const vec *pts, int n); /* append points and scan */
int figure_given(figure *f, const fact *h);
int figure_load(figure *f, const problem *p, const vec *pts);
int figure_knows(const figure *f, const fact *g);
int figure_close(figure *f, const fact *goal, int max_rounds); /* rules.c */
void figure_tidy(figure *f); /* what the facts say without any theorem */
int figure_turn(const figure *f, int i, int j, int k); /* orientation; 0 if collinear */

/* relations of a predicate: all of them must hold */
int fact_rels(const figure *f, const fact *g, rel *out);

/* building blocks shared by the rules */
rel rel_new(int sys);
void rel_put(rel *r, int v, int c);
int rel_angle(const figure *f, rel *r, int degrees); /* fix the constant modulo 180 */
double rel_error(const figure *f, const rel *r);
int figure_add(figure *f, const rel *r, int rule, const uint8_t *pt, int npt, const rel *prem,
               int nprem);
int figure_implies(const figure *f, const rel *r);

rel rel_parallel(const figure *f, int a, int b, int c, int d);
rel rel_perp(const figure *f, int a, int b, int c, int d);
rel rel_equal(int a, int b, int c, int d);
rel rel_ratio(int a, int b, int c, int d, int e, int g, int h, int i);
/* angle at a from ab to ac, plus or minus the angle at p from pq to pr, is zero modulo 180 */
rel rel_corner(const figure *f, int a, int b, int c, int p, int q, int r, int sign);
int rel_scale(rel *r, int sys, int a, int b, int c, int d, int p, int q);

/* ---------- proofs (proof.c) ---------- */

typedef struct {
  int step;
  int64_t num, den;
} coef_;

typedef struct {
  int n;
  coef_ *c;
} combo;

typedef struct {
  int nstep;
  int *id;      /* indices into figure.steps, increasing */
  combo **prem; /* certificate of each premise of each step */
  int ngoal;
  rel goal[8];
  combo cert[8];
} proof;

proof *proof_find(figure *f, const fact *goal);
void proof_free(proof *p, const figure *f);
void proof_json(strbuf *b, const problem *p, const figure *f, const proof *r);

/* ---------- search for auxiliary points (search.c) ---------- */

typedef struct {
  int use;          /* USE_* */
  int points;       /* auxiliary points per attempt */
  int contest;      /* candidates compared for each point; 1 means uniform choice */
  int forget;       /* throw away what failed attempts prove about the original figure */
  long attempts;    /* budget */
  double seconds;   /* budget, 0 for none */
  int threads;
  uint64_t seed;
  const char *const *ideas; /* what the first attempts add, such as "x = foot x a b c; y = ..." */
  int nideas;
  const vec *picture; /* the proof is to fit this picture, NaN for unknown places; NULL: any */
} search_options;

typedef struct {
  int drawn;         /* a diagram was found */
  int solved;
  long attempts;     /* index of the attempt that succeeded, or attempts made */
  double seconds;
  problem extended;  /* the problem with the auxiliary points that are needed */
  vec pts[MAXP];     /* its diagram */
  int extra;         /* how many were added */
  int porisms;       /* attempts that failed but taught something */
  int episodes;
} search_result;

typedef struct {
  problem p;
  vec pts[MAXP];
} drawing;

typedef struct {
  int n[NSYS];
  int16_t *v[NSYS]; /* sys_frame of each system of a figure */
} frames;

/* The start of an independent random sequence for each (seed, kind, i). */
uint64_t stream(uint64_t seed, uint64_t kind, uint64_t i);
int propose(problem *p, vec *pts, uint64_t *rng, int contest, int recent);
int drawing_closes(const problem *p, const vec *pts, int use);
int drawing_remove(problem *p, vec *pts, int k);
figure *figure_extend(const figure *f, const drawing *d);
void frames_set(frames *w, const figure *base);
void frames_free(frames *w);
int figure_gain(figure *base, const frames *w, const figure *f, int learn);
int search_solve(const problem *p, const search_options *o, search_result *r);

void porism_ready(void); /* fills the tables, once */

/* ---------- random figures (explore.c) ---------- */

char *porism_examples(uint64_t seed, int figures, int attempts, int use);
char *porism_audit(uint64_t seed, int figures, int extra, int attempts, int use);

/* ---------- what is always true (discover.c) ---------- */

/* The facts of a figure, as a JSON object; the caller frees it. `xy`, if given, is the picture: x
 * and y of every point in the order of the text. `drawn` lists what the picture shows: "a b" is a
 * segment, "a b c" the circle through three points, "o (a)" the circle around o through a, with
 * commas between them; without it, lines and circles are read off the constructions.
 *
 * "picture" is the figure, "facts" are the theorems, the most interesting first, and "more" what
 * follows from them at once; at most `limit` of each. If the text ends with a goal, "asked" is the
 * place in this list after which the goal is clear without a theorem: 0 if it is given, -1 if it is
 * not found. With limit 0, "facts" is every true fact with the features that its score is made of. */
char *porism_discover(const char *text, const double *xy, const char *drawn, int use, int limit);

/* ---------- one call for everything (api.c) ---------- */

/* Solve a problem and return a JSON object; the caller frees it. `drafts` is the number of proofs
 * to write before keeping the shortest; 0 returns only the outcome. */
char *porism_solve(const char *name, const char *text, const search_options *o, int drafts);

#endif
