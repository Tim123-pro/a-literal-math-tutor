/* The AlphaGeometry problem language: parsing, printing, and the facts each construction gives.
 *
 *   a b c = triangle a b c; h = on_tline h b a c, on_tline h c a b ? perp a h b c
 */
#include <ctype.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "porism.h"
#include "sketch.h"

#define DEF(name, params, made, facts, sketch) {name, params, made, facts, sketch},
const definition definitions[] = {
#include "definitions.inc"
};
#undef DEF
const int ndefinitions = (int)(sizeof definitions / sizeof definitions[0]);

static const struct {
  const char *name;
  int npt, nnum;
} predicates[NPRED] = {
    [P_COLL] = {"coll", 3, 0},       [P_PARA] = {"para", 4, 0},
    [P_PERP] = {"perp", 4, 0},       [P_CONG] = {"cong", 4, 0},
    [P_EQANGLE] = {"eqangle", 8, 0}, [P_EQRATIO] = {"eqratio", 8, 0},
    [P_CYCLIC] = {"cyclic", 4, 0},   [P_MIDP] = {"midp", 3, 0},
    [P_SIMTRI] = {"simtri", 6, 0},   [P_CONTRI] = {"contri", 6, 0},
    [P_RCONST] = {"rconst", 4, 2},   [P_ACONST] = {"aconst", 3, 1},
};

/* `simtrir` and `contrir` are other systems' names for mirror images; here the picture decides */
static int predicate_find(const char *name) {
  for (int i = 0; i < NPRED; i++) {
    const size_t len = strlen(predicates[i].name);
    if (strncmp(predicates[i].name, name, len)) continue;
    if (!name[len] || ((i == P_SIMTRI || i == P_CONTRI) && !strcmp(name + len, "r"))) return i;
  }
  return -1;
}

/* ---------- output buffer ---------- */

void sb_put(strbuf *b, const char *fmt, ...) {
  va_list ap;
  for (;;) {
    va_start(ap, fmt);
    int k = vsnprintf(b->s ? b->s + b->n : NULL, b->s ? b->cap - b->n : 0, fmt, ap);
    va_end(ap);
    if (k < 0) return;
    if (b->s && b->n + (size_t)k < b->cap) {
      b->n += (size_t)k;
      return;
    }
    size_t cap = b->cap ? b->cap * 2 : 1024;
    while (cap <= b->n + (size_t)k) cap *= 2;
    char *s = realloc(b->s, cap);
    if (!s) return;
    b->s = s;
    b->cap = cap;
  }
}

void sb_free(strbuf *b) {
  free(b->s);
  b->s = NULL;
  b->n = b->cap = 0;
}

/* ---------- tokens ---------- */

typedef struct {
  const char *p;
  char tok[64];
  size_t len;
} lexer;

static int is_word(char c) {
  return isalnum((unsigned char)c) || c == '_' || c == '@' || c == '.' || c == '-' || c == '\'';
}

static int next(lexer *lx) {
  while (*lx->p == ' ' || *lx->p == '\t') lx->p++;
  lx->len = 0;
  if (!*lx->p || *lx->p == '\n' || *lx->p == '\r') return 0;
  if (is_word(*lx->p)) {
    while (is_word(*lx->p) && lx->len + 1 < sizeof lx->tok) lx->tok[lx->len++] = *lx->p++;
  } else {
    lx->tok[lx->len++] = *lx->p++;
  }
  lx->tok[lx->len] = 0;
  return 1;
}

static int is_tok(const lexer *lx, char c) { return lx->len == 1 && lx->tok[0] == c; }

static int fail(char *err, size_t nerr, const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  if (err && nerr) vsnprintf(err, nerr, fmt, ap);
  va_end(ap);
  return 0;
}

int problem_find(const problem *p, const char *name) {
  for (int i = 0; i < p->npt; i++)
    if (!strcmp(p->pt[i], name)) return i;
  return -1;
}

int definition_find(const char *name, size_t len) {
  for (int i = 0; i < ndefinitions; i++)
    if (strlen(definitions[i].name) == len && !strncmp(definitions[i].name, name, len)) return i;
  return -1;
}

int definition_params(int def, uint8_t *made, int *has_number) {
  const char *s = definitions[def].params, *m = definitions[def].made;
  int n = 0;
  if (has_number) *has_number = 0;
  for (; *s; s++) {
    if (*s == ' ') continue;
    if (made) made[n] = strchr(m, *s) != NULL;
    if (has_number && isupper((unsigned char)*s)) *has_number = 1;
    n++;
  }
  return n;
}

/* ---------- parsing ---------- */

static int parse_clause(problem *p, lexer *lx, char *err, size_t nerr) {
  if (p->nclause >= MAXP) return fail(err, nerr, "too many clauses");
  clause *c = &p->cl[p->nclause];
  memset(c, 0, sizeof *c);
  while (next(lx) && !is_tok(lx, '=')) {
    if (c->npt >= 8 || p->npt >= MAXP) return fail(err, nerr, "too many points");
    char *at = strchr(lx->tok, '@');
    if (at) {
      *at = 0;
      char *end;
      c->fx[c->npt] = strtod(at + 1, &end);
      c->fy[c->npt] = *end == '_' ? strtod(end + 1, NULL) : 0;
      c->fixed = 1;
    }
    if (strlen(lx->tok) >= NAMELEN) return fail(err, nerr, "point name too long: %s", lx->tok);
    if (problem_find(p, lx->tok) >= 0) return fail(err, nerr, "point defined twice: %s", lx->tok);
    strcpy(p->pt[p->npt], lx->tok);
    p->owner[p->npt] = (uint8_t)p->nclause;
    c->pt[c->npt++] = (uint8_t)p->npt++;
  }
  if (!is_tok(lx, '=') || !c->npt) return fail(err, nerr, "expected 'points = construction'");
  int more = 1;
  while (more) {
    if (!next(lx)) return fail(err, nerr, "expected a construction");
    if (c->ncall >= 4) return fail(err, nerr, "too many constructions in one clause");
    call *k = &c->calls[c->ncall++];
    int def = definition_find(lx->tok, lx->len);
    if (def < 0) return fail(err, nerr, "unknown construction: %s", lx->tok);
    k->def = (uint8_t)def;
    uint8_t made[12], args[12], nargs = 0;
    int np = definition_params(def, made, NULL), nmade = 0, number = 0;
    for (int i = 0; i < np; i++) nmade += made[i];
    more = 0;
    while (next(lx)) {
      if (is_tok(lx, ',')) { more = 1; break; }
      if (is_tok(lx, ';') || is_tok(lx, '?')) break;
      if (nargs >= 12) return fail(err, nerr, "too many arguments");
      int q = problem_find(p, lx->tok);
      if (q < 0) {
        char *end;
        double v = strtod(lx->tok, &end);
        if (*end) return fail(err, nerr, "unknown point: %s", lx->tok);
        k->num = (int16_t)v;
        number = 1;
        q = 0;
      }
      args[nargs++] = (uint8_t)q;
    }
    if (nargs == np) {
      memcpy(k->arg, args, nargs);
    } else if (nargs == np - nmade && nmade == c->npt) {
      /* the new points were left out */
      int a = 0, m = 0;
      for (int i = 0; i < np; i++) k->arg[i] = made[i] ? c->pt[m++] : args[a++];
    } else {
      return fail(err, nerr, "%s takes %d arguments", definitions[def].name, np);
    }
    (void)number;
    k->narg = (uint8_t)np;
  }
  p->nclause++;
  return 1;
}

int clause_append(problem *p, const char *text, char *err, size_t nerr) {
  lexer lx = {text, {0}, 0};
  problem saved = *p;
  if (parse_clause(p, &lx, err, nerr)) return 1;
  *p = saved;
  return 0;
}

int problem_parse(problem *p, const char *name, const char *text, char *err, size_t nerr) {
  memset(p, 0, sizeof *p);
  snprintf(p->name, sizeof p->name, "%s", name ? name : "");
  lexer lx = {text, {0}, 0};
  for (;;) {
    if (!parse_clause(p, &lx, err, nerr)) return 0;
    if (is_tok(&lx, ';')) {
      const char *q = lx.p;
      while (*q == ' ') q++;
      if (!*q || *q == '\n') return 1; /* trailing semicolon */
      if (*q == '?') { next(&lx); break; }
      continue;
    }
    break;
  }
  if (!is_tok(&lx, '?')) return 1;
  if (!next(&lx)) return fail(err, nerr, "expected a goal");
  const int pred = predicate_find(lx.tok);
  if (pred < 0) return fail(err, nerr, "unknown predicate: %s", lx.tok);
  p->goal.pred = (uint8_t)pred;
  int nnum = 0;
  while (next(&lx)) {
    int q = problem_find(p, lx.tok);
    if (p->goal.n >= 12) return fail(err, nerr, "too many points in the goal");
    if (q >= 0) p->goal.p[p->goal.n++] = (uint8_t)q;
    else if (isdigit((unsigned char)lx.tok[0]) && nnum < 2) p->goal.num[nnum++] = (int16_t)atoi(lx.tok);
    else return fail(err, nerr, "unknown point: %s", lx.tok);
  }
  if (p->goal.n < predicates[pred].npt || nnum != predicates[pred].nnum)
    return fail(err, nerr, "%s takes %d points", predicates[pred].name, predicates[pred].npt);
  p->has_goal = 1;
  return 1;
}

/* ---------- printing ---------- */

int fact_print(const problem *p, const fact *f, char *out, size_t cap) {
  int n = snprintf(out, cap, "%s", predicates[f->pred].name);
  for (int i = 0; i < f->n; i++) n += snprintf(out + n, cap - (size_t)n, " %s", p->pt[f->p[i]]);
  for (int i = 0; i < predicates[f->pred].nnum; i++)
    n += snprintf(out + n, cap - (size_t)n, " %d", f->num[i]);
  return n;
}

int clause_print(const problem *p, int k, char *out, size_t cap) {
  const clause *c = &p->cl[k];
  int n = 0;
  for (int i = 0; i < c->npt; i++) n += snprintf(out + n, cap - (size_t)n, "%s ", p->pt[c->pt[i]]);
  n += snprintf(out + n, cap - (size_t)n, "=");
  for (int j = 0; j < c->ncall; j++) {
    const call *q = &c->calls[j];
    n += snprintf(out + n, cap - (size_t)n, "%s %s", j ? "," : "", definitions[q->def].name);
    int i = 0;
    for (const char *s = definitions[q->def].params; *s; s++) {
      if (*s == ' ') continue;
      if (isupper((unsigned char)*s)) n += snprintf(out + n, cap - (size_t)n, " %d", q->num);
      else n += snprintf(out + n, cap - (size_t)n, " %s", p->pt[q->arg[i]]);
      i++;
    }
  }
  return n;
}

int problem_print(const problem *p, int with_goal, char *out, size_t cap) {
  int n = 0;
  if (cap) out[0] = 0;
  for (int k = 0; k < p->nclause; k++) {
    if (k) n += snprintf(out + n, cap - (size_t)n, "; ");
    n += clause_print(p, k, out + n, cap - (size_t)n);
  }
  if (with_goal && p->has_goal) {
    n += snprintf(out + n, cap - (size_t)n, " ? ");
    n += fact_print(p, &p->goal, out + n, cap - (size_t)n);
  }
  return n;
}

/* ---------- facts of a clause ---------- */

int call_facts(const call *q, fact *out, int max) {
  const definition *d = &definitions[q->def];
  char params[16];
  int np = 0, n = 0;
  for (const char *s = d->params; *s; s++)
    if (*s != ' ') params[np++] = *s;
  params[np] = 0;
  const char *s = d->facts;
  while (*s && n < max) {
    fact *f = &out[n++];
    memset(f, 0, sizeof *f);
    char word[16];
    int w = 0, nnum = 0;
    while (*s && *s != ' ') word[w++] = *s++;
    word[w] = 0;
    f->pred = (uint8_t)predicate_find(word);
    while (*s && *s != ',') {
      if (*s == ' ') { s++; continue; }
      if (isdigit((unsigned char)*s)) f->num[nnum++] = (int16_t)strtol(s, (char **)&s, 10);
      else if (isupper((unsigned char)*s)) { f->num[nnum++] = q->num; s++; }
      else { f->p[f->n++] = q->arg[strchr(params, *s) - params]; s++; }
    }
    if (*s == ',') s += 2;
  }
  return n;
}

int clause_facts(const problem *p, int k, fact *out, int max) {
  int n = 0;
  for (int j = 0; j < p->cl[k].ncall; j++) n += call_facts(&p->cl[k].calls[j], out + n, max - n);
  return n;
}
