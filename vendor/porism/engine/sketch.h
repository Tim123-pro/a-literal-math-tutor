/* Drawing one construction; the cases are in sketch.c. */
#ifndef PORISM_SKETCH_H
#define PORISM_SKETCH_H

#include "porism.h"

enum {
  SK_FREE, SK_QUADRANGLE, SK_PENTAGON, SK_ISO, SK_RIGHT, SK_RISOS, SK_EQUILATERAL, SK_TRIANGLE12,
  SK_TRAPEZOID, SK_EQTRAPEZOID, SK_RTRAPEZOID, SK_EQQUADRANGLE, SK_EQDIA, SK_RECTANGLE,
  SK_ISQUARE, SK_SQUARE, SK_PARALLELOGRAM, SK_SHIFT, SK_EQTRIANGLE, SK_NSQUARE, SK_PSQUARE,
  SK_LINE, SK_OPLINE, SK_PLINE, SK_TLINE, SK_TANGENT_AT, SK_BLINE, SK_ALINE, SK_BISECTOR,
  SK_AMIRROR, SK_SANGLE, SK_CIRCLE, SK_DIA, SK_CIRCUM, SK_EQDISTANCE, SK_ALINE2, SK_EQANGLE3,
  SK_APOLLONIUS, SK_EQANGLE2, SK_MIDPOINT, SK_MIRROR, SK_REFLECT, SK_FOOT, SK_CIRCUMCENTRE, SK_ORTHOCENTRE,
  SK_INCENTRE, SK_EXCENTRE, SK_INCENTRE2, SK_EXCENTRE2, SK_CENTROID, SK_NINEPOINTS, SK_LL,
  SK_LP, SK_LT, SK_PP, SK_TT, SK_LC, SK_CC, SK_TRISEGMENT, SK_TRISECT, SK_TANGENT,
  SK_CCTANGENT0, SK_CCTANGENT, SK_3PEQ, SK_2L1C, SK_E5128
};

/* What a construction leaves open: a curve, or a choice of two places. */
typedef enum { LINE, RAY, CIRCLE, POINTS } kind;

typedef struct {
  kind k;
  vec p, u;  /* line or ray: a point and a direction; circle: the centre */
  double r;
  int n;     /* POINTS: candidates */
  vec c[2];
} locus;

int sketch_call(const call *q, vec *P, int nold, double scale, uint64_t *rng, locus *l);
int sketch_meet(const clause *c, const locus *l, double scale, vec *out);
int sketch_pull(const problem *p, int k, vec *P);
double sketch_size(const vec *P, int n);

#endif
