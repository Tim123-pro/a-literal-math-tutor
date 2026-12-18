# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#    http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
# ==============================================================================

"""The logic core of AlphaGeometry2."""

import collections
import fractions
import itertools
import math

import guard
import elimination as el
import numericals as ng
from parse import AGPoint


Fraction = fractions.Fraction
DefaultDict = collections.defaultdict
NumCircle = ng.NumCircle
NumLine = ng.NumLine


class FormalLine:
  """Points known to be collinear (immutable)."""

  def __init__(
      self,
      points: list[AGPoint],
      main_pair: tuple[AGPoint, AGPoint],
      direction: el.FormalAngle,
      value: NumLine,
  ):
    assert len(points) > 1
    self.points = points
    self.main_pair = main_pair
    self.direction = direction
    self.value = value


class FormalCircle:
  """Points known to be concyclic, possibly with a center (immutable)."""

  def __init__(
      self,
      defining_points: list[AGPoint],
      points: list[AGPoint],
      centers: list[AGPoint],
      value: NumCircle,
  ):
    self.defining_points = defining_points
    self.points = points
    self.centers = centers
    self.value = value


class DDAR:
  """Main logical engine."""

  def __init__(self, points):

    self.points = list(points)
    assert all(isinstance(point, AGPoint) for point in points)
    self.lines = set()
    self.circles = set()

    self.elim_dist_mul = el.ElimDistMul()
    self.elim_dist_add = el.ElimDistAdd()
    # squared lengths, linear relations only (2.4.0: Pythagoras, Newclid r85/r86): |bc|^2 = |ab|^2 + |ac|^2
    self.elim_dist_sq = el.ElimDistAdd()
    self.elim_angle = el.ElimAngle()

    self.point_subst = {x: x for x in points}
    self.pair_to_line = dict()

    # these three dictionaries are (AGPoint, AGPoint) -> LinComb
    # but the LinComb is only representing a single ElimVar
    # so in an efficient representation, they would be just 2D arrays of ints
    self.pair_to_dist_mul = dict()
    self.pair_to_dist_add = dict()
    self.pair_to_dist_sq = dict()
    self.pair_to_dir = dict()

    for a, b in itertools.combinations(self.points, 2):

      if ng.distance(a.value, b.value) < ng.ATOM:
        continue

      num_line = NumLine.through(a.value, b.value)
      num_direction = num_line.direction()
      direction = self.elim_angle.new_var(num_direction, f'd({a} {b})')
      line = FormalLine(
          points=[a, b],
          main_pair=(a, b),
          direction=direction,
          value=num_line,
      )
      self.pair_to_dir[a, b] = direction
      self.pair_to_dir[b, a] = direction
      self.pair_to_line[a, b] = line
      self.pair_to_line[b, a] = line
      self.lines.add(line)

      dist = ng.distance(a.value, b.value)

      dist_mul = self.elim_dist_mul.new_var(dist, f'log(|{a} {b}|)')
      self.pair_to_dist_mul[a, b] = dist_mul
      self.pair_to_dist_mul[b, a] = dist_mul

      dist_add = self.elim_dist_add.new_var(dist, f'|{a} {b}|')
      self.pair_to_dist_add[a, b] = dist_add
      self.pair_to_dist_add[b, a] = dist_add
      dist_sq = self.elim_dist_sq.new_var(dist * dist, f'|{a} {b}|^2')
      self.pair_to_dist_sq[a, b] = dist_sq
      self.pair_to_dist_sq[b, a] = dist_sq

    self.known_similar = set()
    self.triple_to_circle = (
        dict()
    )  # circles get introduced only once they are interesting
    self.last_small_circles = []  # containing less than 3 points
    self.dist_mul_cache = dict(self.pair_to_dist_mul)
    self.direction_cache = dict(self.pair_to_dir)

  def add_points(self, points):
    """Add new, numerically distinct points while retaining existing state."""
    points = list(points)
    existing_names = {point.name for point in self.points}
    for point in points:
      if not isinstance(point, AGPoint):
        raise TypeError("DDAR points must be AGPoint instances")
      if point.name in existing_names:
        raise ValueError("Duplicate point name: " + point.name)
      if any(ng.distance(point.value, old.value) < ng.ATOM
             for old in self.points):
        raise ValueError("New point coincides with an existing point: " + point.name)
      existing_names.add(point.name)
    for a, b in itertools.combinations(points, 2):
      if ng.distance(a.value, b.value) < ng.ATOM:
        raise ValueError("New points must be pairwise distinct")

    # Validate the whole batch before mutating any of the deduction state.
    for point in points:
      for other in self.points:
        num_line = NumLine.through(point.value, other.value)
        direction = self.elim_angle.new_var(
            num_line.direction(), f'd({point} {other})'
        )
        line = FormalLine([point, other], (point, other), direction, num_line)
        self.pair_to_dir[point, other] = direction
        self.pair_to_dir[other, point] = direction
        self.pair_to_line[point, other] = line
        self.pair_to_line[other, point] = line
        self.lines.add(line)

        dist = ng.distance(point.value, other.value)
        dm = self.elim_dist_mul.new_var(dist, f'log(|{point} {other}|)')
        da = self.elim_dist_add.new_var(dist, f'|{point} {other}|')
        self.pair_to_dist_mul[point, other] = dm
        self.pair_to_dist_mul[other, point] = dm
        self.pair_to_dist_add[point, other] = da
        self.pair_to_dist_add[other, point] = da
        dq = self.elim_dist_sq.new_var(dist * dist, f'|{point} {other}|^2')
        self.pair_to_dist_sq[point, other] = dq
        self.pair_to_dist_sq[other, point] = dq
        self.dist_mul_cache[point, other] = dm
        self.dist_mul_cache[other, point] = dm
        self.direction_cache[point, other] = direction
        self.direction_cache[other, point] = direction
      self.point_subst[point] = point
      self.points.append(point)


  def clone(self):
    """Return an independent deduction state over the same immutable points.

    Elimination variables and numerical primitives are identity-bearing objects,
    so they are deliberately shared. Mutable elimination cores, containers, and
    formal incidence objects are copied while preserving their cross-references.
    """
    res = object.__new__(DDAR)
    res.points = list(self.points)
    res.elim_dist_mul = self.elim_dist_mul.clone()
    res.elim_dist_add = self.elim_dist_add.clone()
    res.elim_dist_sq = self.elim_dist_sq.clone()
    res.right_angles_seen = set(getattr(self, 'right_angles_seen', ()))
    res.midpoints_seen = set(getattr(self, 'midpoints_seen', ()))
    res.sq_used = getattr(self, 'sq_used', False)
    res.ratio_given = getattr(self, 'ratio_given', False)
    res.sq_cand = getattr(self, 'sq_cand', None)
    res.elim_angle = self.elim_angle.clone()
    res.point_subst = dict(self.point_subst)

    line_map = {
        line: FormalLine(list(line.points), line.main_pair, line.direction, line.value)
        for line in self.lines
    }
    res.lines = set(line_map.values())
    res.pair_to_line = {
        pair: line_map[line] for pair, line in self.pair_to_line.items()
    }

    circle_map = {
        circle: FormalCircle(
            None if circle.defining_points is None else list(circle.defining_points),
            list(circle.points), list(circle.centers), circle.value
        )
        for circle in itertools.chain(self.circles, self.last_small_circles)
    }
    res.circles = {circle_map[circle] for circle in self.circles}
    res.last_small_circles = [
        circle_map[circle] for circle in self.last_small_circles
    ]
    res.triple_to_circle = {
        triple: circle_map[circle]
        for triple, circle in self.triple_to_circle.items()
    }

    # Pair expressions refer to the same identity-bearing ElimVars. Their
    # operations are functional; copy the maps and mutable caches themselves.
    res.pair_to_dist_mul = dict(self.pair_to_dist_mul)
    res.pair_to_dist_add = dict(self.pair_to_dist_add)
    res.pair_to_dist_sq = dict(self.pair_to_dist_sq)
    res.pair_to_dir = dict(self.pair_to_dir)
    res.known_similar = set(self.known_similar)
    res.dist_mul_cache = dict(self.dist_mul_cache)
    res.direction_cache = dict(self.direction_cache)
    return res

  def num_identical(self, a, b):
    return (a, b) not in self.pair_to_dist_mul

  def force_pred(self, pred):
    """Adds a predicate as an assumption."""
    pred = pred.replace_points(self.point_subst)

    if pred.name == 'coll':
      self.force_collinear(pred.points)
    elif pred.name in ('angeq', 'para', 'perp', 's_angle', 'aconst', 'eqangle'):
      self.elim_angle.force_zero(self.pred_to_angle(pred))
    elif pred.name in ('distmeq', 'cong', 'eqratio', 'rconst'):
      if pred.name in ('eqratio', 'rconst'):
        self.ratio_given = True   # 2.6.0: Menelaus/Ceva (theorems.py) only matter when ratios are in play
      self.elim_dist_mul.force_one(self.pred_to_dist_mul(pred))
    elif pred.name == 'distseq':
      self.elim_dist_add.force_zero(self.pred_to_dist_add(pred))
    elif pred.name == 'cyclic':
      self.force_concyclic(pred.points, ())
    elif pred.name == 'cyclic_with_centers':
      [num_centers] = pred.constants
      centers = pred.points[:num_centers]
      points = pred.points[num_centers:]
      distinct_points = []
      for x in points:
        if not any(self.num_identical(x, y) for y in distinct_points):
          distinct_points.append(x)
          if len(distinct_points) == 3:
            break
      if len(distinct_points) >= 3:
        self.force_concyclic(points, centers)
      else:
        a0 = points[0]
        c0 = centers[0]
        d0 = self.get_dist_mul(a0, c0)
        for a in points:
          for c in centers:
            d = self.get_dist_mul(a, c)
            self.elim_dist_mul.force_one(d0 / d)
    elif pred.name == 'overlap':
      a, b = pred.points
      self.force_equal_points(a, b)
    elif pred.name == 'acompute':
      print("Warning: acompute predicate doesn't make sense to be forced")
      return
    else:
      raise ValueError('Unexpected predicate:', pred.name)

  def pred_to_angle(self, pred):
    """Translate an angle predicate into an equation."""
    if pred.name == 'angeq':
      assert len(pred.points) == 2 * (len(pred.constants) - 1)
      coefs = pred.constants[:-1]
      const = pred.constants[-1]
      comb = el.LinComb.zero()
      for i, coef in enumerate(coefs):
        a, b = pred.points[2 * i : 2 * (i + 1)]
        comb.iadd_mul(self.pair_to_dir[a, b].comb, coef)
      comb += self.elim_angle.const_frac(Fraction(const) / 180).comb
      return el.FormalAngle(comb)
    elif pred.name == 'eqangle':
      a1, a2, b1, b2, c1, c2, d1, d2 = pred.points
      ang1 = self.pair_to_dir[a1, a2] - self.pair_to_dir[b1, b2]
      ang2 = self.pair_to_dir[c1, c2] - self.pair_to_dir[d1, d2]
      return ang1 - ang2
    elif pred.name == 'para':
      a1, a2, b1, b2 = pred.points
      ang = self.pair_to_dir[a1, a2] - self.pair_to_dir[b1, b2]
      return ang
    elif pred.name == 'perp':
      a1, a2, b1, b2 = pred.points
      ang = (
          self.pair_to_dir[a1, a2]
          - self.pair_to_dir[b1, b2]
          - self.elim_angle.const(1, 2)
      )
      return ang
    elif pred.name in ['s_angle', 'aconst']:
      a1, a2, b1, b2 = pred.points
      [ang] = pred.constants
      ang = Fraction(ang) / Fraction(180)
      ang0 = (
          self.pair_to_dir[a1, a2]
          - self.pair_to_dir[b1, b2]
          - self.elim_angle.const_frac(ang)
      )
      return ang0
    else:
      raise ValueError('Not an angle predicate:', pred.name)

  def pred_to_dist_mul(self, pred):
    """Translate a multiplicative-distance predicate into a log-equation."""
    if pred.name == 'distmeq':
      assert len(pred.points) == 2 * (len(pred.constants) - 1)
      coefs = pred.constants[:-1]
      const = pred.constants[-1]
      assert const > 0
      comb = el.LinComb.zero()
      for i, coef in enumerate(coefs):
        a, b = pred.points[2 * i : 2 * (i + 1)]
        comb.iadd_mul(self.pair_to_dist_mul[a, b].comb, coef)
      return el.DistMul(comb) * const
    elif pred.name == 'cong':
      a, b, c, d = pred.points
      d1 = self.get_dist_mul(a, b)
      d2 = self.get_dist_mul(c, d)
      return d1 / d2
    elif pred.name == 'rconst':
      a, b, c, d = pred.points
      d1 = self.get_dist_mul(a, b)
      d2 = self.get_dist_mul(c, d)
      [const] = pred.constants
      return d1 / d2 / Fraction(const)
    elif pred.name == 'eqratio':
      a, b, c, d, e, f, g, h = pred.points
      rat1 = self.get_dist_ratio(a, b, c, d)
      rat2 = self.get_dist_ratio(e, f, g, h)
      return rat1 / rat2
    else:
      raise ValueError('Not a ratio predicate:', pred.name)

  def pred_to_dist_add(self, pred):
    if pred.name == 'distseq':
      assert len(pred.points) == 2 * len(pred.constants)
      _ = pred.constants[:-1]
      comb = el.LinComb.zero()
      for i, coef in enumerate(pred.constants):
        a, b = pred.points[2 * i : 2 * (i + 1)]
        comb.iadd_mul(self.pair_to_dist_add[a, b].comb, coef)
      return el.DistAdd(comb)
    else:
      raise ValueError('Not a sum predicate:', pred.name)

  def check_pred(self, pred):
    """Returns whether a predicate is known to be satisfied (in the DB)."""

    if pred.name != 'overlap':
      pred = pred.replace_points(self.point_subst)

    if pred.name == 'coll':
      return self.check_collinear(pred.points)
    elif pred.name in ('angeq', 'para', 'perp', 's_angle', 'aconst', 'eqangle'):
      res = self.pred_to_angle(pred)
      res = self.elim_angle.simplify(res)
      return res.is_zero()
    elif pred.name in ('distmeq', 'cong', 'eqratio', 'rconst'):
      res = self.pred_to_dist_mul(pred)
      res = self.elim_dist_mul.simplify(res)
      return res.is_one()
    elif pred.name == 'distseq':
      res = self.pred_to_dist_add(pred)
      res = self.elim_dist_add.simplify(res)
      return res.is_zero()
    elif pred.name == 'cyclic':
      return self.check_concyclic(pred.points)
    elif pred.name == 'cyclic_with_centers':
      [num_centers] = pred.constants
      centers = pred.points[:num_centers]
      points = pred.points[num_centers:]
      return self.check_concyclic(points, centers)
    elif pred.name == 'overlap':
      a, b = pred.points
      return self.check_equal_points(a, b)
    elif pred.name == 'acompute':
      a1, a2, b1, b2 = pred.points
      ang = self.pair_to_dir[a1, a2] - self.pair_to_dir[b1, b2]
      ang = self.elim_angle.simplify(ang)
      if all(v == el.angle_unit for v in ang.comb.d.keys()):
        return ang.comb.d.get(el.angle_unit, Fraction(0))
      else:
        return None
    else:
      raise ValueError('Unexpected predicate:', pred.name)

  ####### Loop
  def deduction_closure(self, verbose=False, progress_dot=True):
    """Infers all further facts deducible on the given point."""
    # self.elim_dist_mul.core.display()
    changed = True
    while changed:
      # for _ in range(5):
      if not verbose and progress_dot:
        print('.', flush=True, end='')
      self.update_cache()
      changed = False

      if verbose:
        print('  Similar triangles...')
      changed_last = self.search_similar(verbose=verbose)
      changed = changed or changed_last
      if changed_last:
        self.update_cache()
      if verbose:
        print('  ... similar triangles      ', end='')
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Cyclic quadrilaterals...   ', end='')
      changed_last = self.search_concyclic()
      changed = changed or changed_last
      if changed_last:
        self.update_cache()
      if verbose:
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Circles...                 ', end='')
      changed_last = self.search_circles()
      changed = changed or changed_last
      if verbose:
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Angle bisectors...         ', end='')
      changed_last = self.search_bisectors()
      changed = changed or changed_last
      if verbose:
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Merging points...          ', end='')
      changed_last = self.merge_points()
      changed = changed or changed_last
      if verbose:
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Sync add / mul dist...     ', end='')
      changed_last = self.transfer_dist_add_mul()
      changed = changed or changed_last
      changed_last = self.search_pythagoras()
      changed = changed or changed_last
      changed_last = self.search_medians()
      changed = changed or changed_last
      changed_last = self.transfer_dist_sq_mul()
      changed = changed or changed_last
      if verbose:
        print(['----', 'Updated'][changed_last])

      if verbose:
        print('  Sync segments / arcs...    ', end='')
      changed_last = self.transfer_dist_arc_mul()
      changed = changed or changed_last
      if verbose:
        print(['----', 'Updated'][changed_last])

  def search_similar(self, verbose):
    """Looks for similar triangles, and infers approproate facts."""
    sss = dict()
    aa = dict()
    sas = dict()
    ssa = dict()
    ssa_triangles = set()
    similar_pairs = []
    count = 0
    for a in self.points:
      for b in self.points:
        if self.num_identical(a, b):
          continue
        encountered = self.elim_angle.was_encountered(
            self.pair_to_dir[a, b]
        ) or self.elim_dist_mul.was_encountered(self.pair_to_dist_mul[a, b])
        if not encountered:
          continue
        for c in self.points:
          if guard.expired():
            return False  # No facts have been committed yet in this search.
          if self.num_identical(a, c):
            continue
          if self.num_identical(b, c):
            continue
          orient = ng.orientation(a.value, b.value, c.value)
          if orient == 0:
            continue
          count += 1
          rat1 = self.get_dist_ratio(a, b, a, c)
          ang1 = self.get_point_angle(a, b, a, c)
          rat2 = self.get_dist_ratio(c, b, c, a)
          ang2 = self.get_point_angle(c, b, c, a)

          if (rat1, rat2) in sss:
            (a0, b0, c0), (_, _) = sss[rat1, rat2]
            similar_pairs.append(((a0, b0, c0), (a, b, c)))
          else:
            sss[rat1, rat2] = (a, b, c), (rat1, rat2)

          if (ang1, ang2) in aa:
            (a0, b0, c0), (_, _) = aa[ang1, ang2]
            similar_pairs.append(((a0, b0, c0), (a, b, c)))
          else:
            aa[ang1, ang2] = (a, b, c), (ang1, ang2)
            aa[-ang1, -ang2] = (a, b, c), (-ang1, -ang2)

          if (ang1, rat1, orient) in sas:
            (a0, b0, c0), (_, _) = sas[ang1, rat1, orient]
            similar_pairs.append(((a0, b0, c0), (a, b, c)))
          else:
            sas[ang1, rat1, orient] = (a, b, c), (ang1, rat1)
            sas[-ang1, rat1, -orient] = (a, b, c), (-ang1, rat1)

          for a1, b1, c1, ang, rat, cur_orient in (
              (a, b, c, ang1, rat2, orient),
              (c, b, a, ang2, rat1, -orient),
          ):
            if (
                ng.distance(c1.value, b1.value)
                - ng.distance(c1.value, a1.value)
                > ng.ATOM
            ):
              if (a1, b1, c1) in ssa_triangles:
                continue
              ssa_triangles.add((a1, b1, c1))
              if (ang, rat, cur_orient) in ssa:
                (a0, b0, c0), (_, _) = ssa[ang, rat, cur_orient]
                similar_pairs.append(((a0, b0, c0), (a1, b1, c1)))
              else:
                ssa[ang, rat, cur_orient] = (a1, b1, c1), (ang, rat)
                ssa[-ang, rat, -cur_orient] = (a1, b1, c1), (-ang, rat)

    if verbose:
      print(f'    {count} triangles checked')
      print(f'    {len(similar_pairs)} similar pairs found')

    changed = False
    for triangle1, triangle2 in similar_pairs:
      changed = self.force_similar(triangle1, triangle2) or changed

    return changed

  def search_bisectors(self):
    """Angle bisector theorem, both ways (a rule AlphaGeometry 2's DDAR doesn't have; Newclid's r11 / r12).

    For a triangle abc and a point d on line bc (d != b, c):
      angle(ab, ad) = angle(ad, ac)  <=>  |db| / |dc| = |ab| / |ac|.
    With directed angles between lines this covers the internal and the external bisector, and both are true.
    Only configurations where the relation holds numerically are looked at."""
    changed = False
    for line in list(self.lines):
      pts = [p for p in line.points if self.point_subst.get(p, p) is p]
      if len(pts) < 3:
        continue
      on_line = set(line.points)
      apexes = [a for a in self.points
                if a not in on_line and self.point_subst.get(a, a) is a and line.value.distance(a.value) >= ng.ATOM]
      for b, c in itertools.combinations(pts, 2):
        if self.num_identical(b, c):
          continue
        for d in pts:
          if d is b or d is c or self.num_identical(d, b) or self.num_identical(d, c):
            continue
          db, dc = ng.distance(d.value, b.value), ng.distance(d.value, c.value)
          for a in apexes:
            if guard.expired():
              return changed
            # the relation must hold in the figure (cheap, and rare): test that first
            ab, ac = ng.distance(a.value, b.value), ng.distance(a.value, c.value)
            if abs(db * ac - dc * ab) > 1e-9 * max(1.0, db * ac):
              continue
            t1 = ng.direction(d.value - a.value) - ng.direction(b.value - a.value)
            t2 = ng.direction(c.value - a.value) - ng.direction(d.value - a.value)
            if abs((t1 - t2 + 0.5) % 1 - 0.5) > 1e-9:
              continue
            ang = self.get_point_angle(a, b, a, d) - self.get_point_angle(a, d, a, c)
            ang_known = self.elim_angle.simplify(ang).is_zero()
            rat = self.get_dist_ratio(d, c, d, b) / self.get_dist_ratio(a, c, a, b)
            rat_known = self.elim_dist_mul.simplify(rat).is_one()
            if ang_known == rat_known:
              continue
            if ang_known:
              changed = self.elim_dist_mul.force_one(rat) or changed
            else:
              changed = self.elim_angle.force_zero(ang) or changed
    return changed

  def search_power_of_point(self):
    """Apply the secant-secant power theorem for known circles."""
    changed = False
    for circle in list(self.circles):
      circle_points = set(circle.points)
      for p in self.points:
        if guard.expired():
          return changed
        secants = []
        for line in self.lines:
          if guard.expired():
            return changed
          if p not in line.points:
            continue
          on_circle = [
              x for x in line.points
              if x in circle_points and not self.num_identical(x, p)
          ]
          for a, b in itertools.combinations(on_circle, 2):
            if guard.expired():
              return changed
            if not self.num_identical(a, b):
              secants.append((line, a, b))
        for i, (line1, a, b) in enumerate(secants):
          if guard.expired():
            return changed
          for line2, c, d in secants[i + 1:]:
            if guard.expired():
              return changed
            if line1 is line2:
              continue
            if any(self.num_identical(x, y)
                   for x, y in ((a, c), (a, d), (b, c), (b, d))):
              continue
            relation = (
                self.get_dist_mul(p, a) * self.get_dist_mul(p, b)
                / (self.get_dist_mul(p, c) * self.get_dist_mul(p, d))
            )
            if abs(relation.value - 1.0) > 1e-8:
              continue
            if not self.elim_dist_mul.simplify(relation).is_one():
              changed = self.elim_dist_mul.force_one(relation) or changed
    return changed

  def search_tangent_chord(self):
    """Use the tangent--chord theorem when a radius and tangent are known."""
    changed = False
    for circle in list(self.circles):
      if guard.expired():
        return changed
      if not circle.centers or len(circle.points) < 3:
        continue
      circle_points = list(circle.points)
      for center in circle.centers:
        for tangent_point in circle_points:
          if guard.expired():
            return changed
          if self.num_identical(center, tangent_point):
            continue
          radius_dir = self.pair_to_dir[center, tangent_point]
          for external in self.points:
            if guard.expired():
              return changed
            if (self.num_identical(external, tangent_point)
                or any(self.num_identical(external, point)
                       for point in circle_points)):
              continue
            if (external, tangent_point) not in self.pair_to_line:
              continue
            tangent_dir = self.pair_to_dir[external, tangent_point]
            perpendicular = (
                radius_dir - tangent_dir - self.elim_angle.const(1, 2)
            )
            if not self.elim_angle.simplify(perpendicular).is_zero():
              continue
            for b, c in itertools.combinations(circle_points, 2):
              if (self.num_identical(b, tangent_point)
                  or self.num_identical(c, tangent_point)
                  or self.num_identical(b, c)):
                continue
              tangent_chord = (
                  self.pair_to_dir[tangent_point, b] - tangent_dir
              )
              inscribed = (
                  self.pair_to_dir[c, b] - self.pair_to_dir[c, tangent_point]
              )
              relation = tangent_chord - inscribed
              # force_zero asserts the relation numerically; skip (never crash) a near-degenerate figure
              if abs((relation.value + 0.5) % 1 - 0.5) > 1e-7:
                continue
              changed = self.elim_angle.force_zero(relation) or changed
    return changed

  def search_concyclic(self):
    """Looks for cyclic quadrilaterals, and infers appropriate facts."""
    changed = False
    for a in self.points:
      for b in self.points:
        ang_to_points_centers = DefaultDict(lambda: ([], []))
        on_line = []
        for c in self.points:
          if guard.expired():
            return changed
          if self.num_identical(a, c):
            continue
          if self.num_identical(b, c):
            continue

          # 'c' on the circle
          ang = self.get_point_angle(c, a, c, b)

          if ang.is_zero():
            on_line.append(c)

          if self.num_identical(a, b):
            continue

          if not ng.collinear(a.value, b.value, c.value):
            points, _ = ang_to_points_centers[ang]
            points.append(c)

          dist_ratio = self.get_dist_ratio(c, a, c, b)
          if dist_ratio.is_one():  # 'c' as a center
            halfang = self.get_point_angle(a, c, a, b) + self.elim_angle.const(
                1, 2
            )
            _, centers = ang_to_points_centers[halfang]
            centers.append(c)

        for c in on_line:
          changed = self.force_collinear([a, b, c]) or changed

        for points, centers in ang_to_points_centers.values():
          if len(points) >= 2 or (centers and points):
            changed = self.force_concyclic([a, b] + points, centers) or changed

    return changed

  def search_circles(self):
    """Looks for equal distances implying a circle."""
    changed = False
    self.last_small_circles = []

    for a in self.points:
      dist_to_points = dict()
      for b in self.points:
        if guard.expired():
          return changed
        if self.num_identical(a, b):
          continue
        dist = self.get_dist_mul(a, b)
        if dist not in dist_to_points:
          dist_to_points[dist] = [(b, dist)]
        else:
          dist_to_points[dist].append((b, dist))

      for _, points in dist_to_points.items():
        if len(points) <= 1:
          continue
        distinct_points = []
        for point, _ in points:
          if any(self.num_identical(point, x) for x in distinct_points):
            continue
          distinct_points.append(point)
        points_only = [point for point, _ in points]

        if len(distinct_points) >= 3:
          changed = self.force_concyclic(points_only, (a,)) or changed
        else:
          self.last_small_circles.append(
              FormalCircle(
                  defining_points=None,
                  points=points_only,
                  centers=(a,),
                  value=NumCircle(
                      center=a.value,
                      r=ng.distance(a.value, points_only[0].value),
                  ),
              )
          )

    return changed

  def merge_points(self):
    """Looks for points that are provably equal, and merges them."""

    changed = False
    # find objects passing through pairs of equal points
    same_pairs = {
        (a, b): []
        for a, b in itertools.combinations(self.points, 2)
        if self.num_identical(a, b)
    }
    if not same_pairs:
      return False

    for obj in itertools.chain(
        self.lines, self.last_small_circles, self.circles
    ):
      for a in obj.points:
        for b in obj.points:
          l = same_pairs.get((a, b))
          if l is None:
            continue
          l.append(obj)

    # merge multiple centers of the same circle
    for circle in list(self.circles):
      if len(circle.centers) > 1:
        for center in circle.centers[1:]:
          self.force_equal_points(circle.centers[0], center)

    # if two such objects for a single pair are not tangent, merge them
    for (a, b), objs in same_pairs.items():
      if len(objs) <= 1:
        continue
      intersection_dirs = []
      for obj in objs:
        if isinstance(obj, FormalCircle):
          intersection_dirs.append(
              ng.direction(a.value - obj.value.center) + 0.5
          )
        elif isinstance(obj, FormalLine):
          intersection_dirs.append(obj.value.direction())
        else:
          raise ValueError(f'Unexpected type {type(obj)}')
      d0 = intersection_dirs[0]
      for d1 in intersection_dirs[1:]:
        if abs((d0 - d1 + 0.5) % 1 - 0.5) ** 2 >= ng.ATOM:
          self.force_equal_points(a, b)
          changed = (
              True  # we were not searching through previously merged points
          )
          break

    if changed:
      self.update_cache()
    return changed

  def transfer_dist_add_mul(self):
    """Translate the facts between additive / multiplicative distance groups."""
    # go through all pairs of distinct points
    # normalize both mul_dist and add_dist
    # and make the other equal
    changed = False
    mul_to_add = dict()
    add_to_mul = dict()
    for a, b in itertools.combinations(self.points, 2):
      if guard.expired():
        return changed
      if self.num_identical(a, b):
        continue
      mul = self.get_dist_mul(a, b)
      add = self.get_dist_add(a, b)
      mul_n, mul_coef = mul.normalize()
      add_n, add_coef = add.normalize()
      # mul_n = mul / mul_coef
      # add_n = add / add_coef
      mul1 = mul / add_coef  # add_n in multiplicative representation
      add1 = add / mul_coef  # mul_n in additive representation
      assert abs(add_n.value - mul1.value) ** 2 < ng.ATOM, (
          add_n.value,
          mul1.value,
      )
      assert abs(mul_n.value - add1.value) ** 2 < ng.ATOM, (
          mul_n.value,
          add1.value,
      )
      if mul_n in mul_to_add:
        add2 = mul_to_add[mul_n]
        changed = self.elim_dist_add.force_zero(add2 - add1) or changed
      else:
        mul_to_add[mul_n] = add1
      if add_n in add_to_mul:
        mul2 = add_to_mul[add_n]
        changed = self.elim_dist_mul.force_one(mul2 / mul1) or changed
      else:
        add_to_mul[add_n] = mul1

    return changed

  def _sq_candidates(self):
    """Right angles and midpoints in the drawn figure (numeric, computed once per set of points)."""
    cache = getattr(self, 'sq_cand', None)
    if cache is not None and cache[0] == len(self.points):
      return cache[1], cache[2]
    rights, mids = [], []
    pts = self.points
    for a in pts:
      ax, ay = a.value[0], a.value[1]
      vec = [(x, x.value[0] - ax, x.value[1] - ay) for x in pts if x is not a and not self.num_identical(a, x)]
      for i in range(len(vec)):
        b, ux, uy = vec[i]
        nu = math.hypot(ux, uy)
        for c, vx, vy in vec[i + 1:]:
          if abs(ux * vx + uy * vy) <= 1e-9 * nu * math.hypot(vx, vy) and not self.num_identical(b, c):
            rights.append((a, b, c))
    for b, c in itertools.combinations(pts, 2):
      if self.num_identical(b, c):
        continue
      mx, my = (b.value[0] + c.value[0]) / 2, (b.value[1] + c.value[1]) / 2
      for m in pts:
        if m is not b and m is not c and abs(m.value[0] - mx) + abs(m.value[1] - my) <= 1e-9 * (1 + abs(mx) + abs(my)):
          mids.append((m, b, c))
    self.sq_cand = (len(pts), rights, mids)
    return rights, mids

  def search_pythagoras(self):
    """Right angles give linear relations between squared lengths (Pythagoras; Newclid r85/r86).

    For every right angle bac of the drawn figure that the angle table proves: |bc|^2 = |ab|^2 + |ac|^2."""
    changed = False
    seen = getattr(self, 'right_angles_seen', None)
    if seen is None:
      seen = self.right_angles_seen = set()
    rights, _ = self._sq_candidates()
    half = None
    for a, b, c in rights:
      if guard.expired():
        return changed
      if (a, b, c) in seen:
        continue
      if half is None:
        half = self.elim_angle.const(1, 2)
      if not (self.direction_cache[a, b] - self.direction_cache[a, c] - half).is_zero():
        continue
      seen.add((a, b, c))
      self.sq_used = True
      rel = self.pair_to_dist_sq[b, c] - self.pair_to_dist_sq[a, b] - self.pair_to_dist_sq[a, c]
      if abs(rel.value) <= 1e-7 * max(1.0, self.pair_to_dist_sq[b, c].value) and not self.elim_dist_sq.simplify(rel).is_zero():
        changed = self.elim_dist_sq.force_zero(rel) or changed
    return changed

  def search_medians(self):
    """Median length (Apollonius; Newclid r89): m the midpoint of bc gives 4|am|^2 = 2|ab|^2 + 2|ac|^2 - |bc|^2
    for every other point a. A midpoint must be proven by the tables (b, m, c collinear and |mb| = |mc|)."""
    changed = False
    seen = getattr(self, 'midpoints_seen', None)
    if seen is None:
      seen = self.midpoints_seen = set()
    _, mids = self._sq_candidates()
    for m, b, c in mids:
      if guard.expired():
        return changed
      if (m, b, c) in seen:
        continue
      if not self.check_collinear([m, b, c]) or not (self.dist_mul_cache[m, b] / self.dist_mul_cache[m, c]).is_one():
        continue
      seen.add((m, b, c))
      self.sq_used = True
      for a in self.points:
        if a in (b, c, m) or self.num_identical(a, m):
          continue
        rel = self.pair_to_dist_sq[a, m] * 4 - self.pair_to_dist_sq[a, b] * 2 - self.pair_to_dist_sq[a, c] * 2 + self.pair_to_dist_sq[b, c]
        if abs(rel.value) <= 1e-7 * max(1.0, self.pair_to_dist_sq[b, c].value) and not self.elim_dist_sq.simplify(rel).is_zero():
          changed = self.elim_dist_sq.force_zero(rel) or changed
    return changed

  def transfer_dist_sq_mul(self):
    """Translate facts between the squared-length table and the ratio table, both ways.

    ratio table -> squares: |ab| = r |cd| with r rational gives |ab|^2 = r^2 |cd|^2.
    squares -> ratio table: |ab|^2 = q |cd|^2 gives |ab| / |cd| = sqrt(q) (a ratio of prime powers, halves allowed)."""
    changed = False
    if not getattr(self, 'sq_used', False):   # no right angle or median yet: the squares add nothing
      return changed
    by_mul = dict()
    by_sq = dict()
    for a, b in itertools.combinations(self.points, 2):
      if guard.expired():
        return changed
      if self.num_identical(a, b):
        continue
      mul_n, mul_coef = self.dist_mul_cache[a, b].normalize()
      if mul_n in by_mul:
        (c, d), coef0 = by_mul[mul_n]
        # |ab| = mul_coef * N, |cd| = coef0 * N
        rel = self.pair_to_dist_sq[a, b] * (coef0 * coef0) - self.pair_to_dist_sq[c, d] * (mul_coef * mul_coef)
        if abs(rel.value) < 1e-7 * max(1.0, self.pair_to_dist_sq[a, b].value) * float(coef0 * coef0) and not self.elim_dist_sq.simplify(rel).is_zero():
          changed = self.elim_dist_sq.force_zero(rel) or changed
      else:
        by_mul[mul_n] = ((a, b), mul_coef)
      sq = self.elim_dist_sq.simplify(self.pair_to_dist_sq[a, b])
      if sq.is_zero():
        continue
      sq_n, sq_coef = sq.normalize()
      if sq_n in by_sq:
        (c, d), coef0 = by_sq[sq_n]
        q = Fraction(sq_coef) / Fraction(coef0)   # |ab|^2 / |cd|^2
        half = el.DistMul(el.DistMul.frac_value(q).comb * Fraction(1, 2))
        rel = self.dist_mul_cache[a, b] / self.dist_mul_cache[c, d] / half
        if abs(rel.value - 1.0) < 1e-7 and not self.elim_dist_mul.simplify(rel).is_one():
          changed = self.elim_dist_mul.force_one(rel) or changed
      else:
        by_sq[sq_n] = ((a, b), sq_coef)
    return changed

  def transfer_dist_arc_mul(self):
    """Translate facts between equal distances and arc lengths (angles)."""
    changed = False
    for circle in self.circles:
      if len(circle.points) <= 3:
        continue
      dist_to_src = dict()
      arc_to_src = dict()
      for a in circle.points:
        if guard.expired():
          return changed
        for b in circle.points:
          if guard.expired():
            return changed
          if ng.orientation(a.value, b.value, circle.value.center) != 1:
            continue
          arc, _ = self.get_arc(circle, a, b)
          arc_val = self.elim_angle.simplify(arc)
          dist = self.pair_to_dist_mul[a, b]
          dist_val = self.elim_dist_mul.simplify(dist)
          if arc_val in arc_to_src:
            dist2 = arc_to_src[arc_val]
            changed = self.elim_dist_mul.force_one(dist / dist2) or changed
          else:
            arc_to_src[arc] = dist
          if dist_val in dist_to_src:
            arc2 = dist_to_src[dist_val]
            changed = self.elim_angle.force_zero(arc - arc2) or changed
          else:
            dist_to_src[dist] = arc

    return changed

  def force_similar(self, triangle1, triangle2):
    """Adds a fact that the two triangles are similar."""
    if (triangle1, triangle2) in self.known_similar:
      return False
    a, b, c = triangle1
    x, y, z = triangle2
    self.known_similar.add(((a, b, c), (x, y, z)))
    self.known_similar.add(((a, c, b), (x, z, y)))
    self.known_similar.add(((b, a, c), (y, x, z)))
    self.known_similar.add(((c, a, b), (z, x, y)))
    self.known_similar.add(((b, c, a), (y, z, x)))
    self.known_similar.add(((c, b, a), (z, y, x)))

    self.known_similar.add(((x, y, z), (a, b, c)))
    self.known_similar.add(((x, z, y), (a, c, b)))
    self.known_similar.add(((y, x, z), (b, a, c)))
    self.known_similar.add(((z, x, y), (c, a, b)))
    self.known_similar.add(((y, z, x), (b, c, a)))
    self.known_similar.add(((z, y, x), (c, b, a)))

    # print("Similar:", a,b,c, ", ", x,y,z)
    t1_rat1 = self.get_dist_ratio(a, b, a, c)
    t1_ang1 = self.get_point_angle(a, b, a, c)
    t1_rat2 = self.get_dist_ratio(a, b, b, c)
    t1_ang2 = self.get_point_angle(a, b, b, c)
    t2_rat1 = self.get_dist_ratio(x, y, x, z)
    t2_ang1 = self.get_point_angle(x, y, x, z)
    t2_rat2 = self.get_dist_ratio(x, y, y, z)
    t2_ang2 = self.get_point_angle(x, y, y, z)
    if ng.orientation(a.value, b.value, c.value) != ng.orientation(
        x.value, y.value, z.value
    ):
      # opposite orientation
      t2_ang1 = -t2_ang1
      t2_ang2 = -t2_ang2
    else:
      # same orientation
      pass

    changed = False
    changed = self.elim_angle.force_zero(t1_ang1 - t2_ang1) or changed
    changed = self.elim_angle.force_zero(t1_ang2 - t2_ang2) or changed
    changed = self.elim_dist_mul.force_one(t1_rat1 / t2_rat1) or changed
    changed = self.elim_dist_mul.force_one(t1_rat2 / t2_rat2) or changed

    return changed

  ########### Collinearity / concyclicity

  def force_collinear(self, points):
    """Adds a fact that the given points are collinear."""
    assert len(points) > 1
    a = points[0]
    b = max(points, key=lambda b: ng.distance(a.value, b.value))
    c = max(points, key=lambda c: ng.distance(c.value, b.value))
    del a
    if self.num_identical(b, c):
      raise ValueError(
          'Collinearity predicate require at least two points to be distinct'
      )
    line1 = self.pair_to_line[b, c]
    if not all(line1.value.distance(point.value) < ng.ATOM for point in points):
      raise ValueError(
          'Points not numerically collinear: ' + ' '.join(map(str, points))
      )
    if set(line1.points) >= set(points):
      return False

    # find all the lines to be merged & all the points on them
    stack = list(points)
    points_set = set(line1.points)
    points = list(line1.points)
    lines = [line1]
    lines_set = set(lines)
    while stack:
      x = stack.pop()
      if x in points_set:
        continue
      for y in points:
        if self.num_identical(x, y):
          continue
        line = self.pair_to_line.get((x, y))
        if line in lines_set:
          continue
        lines.append(line)
        lines_set.add(line)
        stack.extend(line.points)
      points.append(x)
      points_set.add(x)

    # sort points
    points = sorted(points, key=lambda point: line1.value.position(point.value))

    # order the points
    main_line = FormalLine(
        points=points,
        main_pair=line1.main_pair,
        direction=line1.direction,
        value=line1.value,
    )

    # additive segments on the line
    a = points[0]
    a1 = points[-1]
    for b, c in itertools.combinations(points[1:], 2):
      if self.num_identical(b, c):
        continue
      if self.num_identical(a, b):
        pos_b = self.pair_to_dist_add[a, a1] - self.pair_to_dist_add[a1, b]
      else:
        pos_b = self.pair_to_dist_add[a, b]
      if self.num_identical(a, c):
        pos_c = self.pair_to_dist_add[a, a1] - self.pair_to_dist_add[a1, c]
      else:
        pos_c = self.pair_to_dist_add[a, c]
      self.elim_dist_add.force_zero(
          pos_b + self.pair_to_dist_add[b, c] - pos_c,
      )

    a, b = main_line.main_pair
    # glue the directions of the other lines
    for line in lines:
      self.elim_angle.force_zero(main_line.direction - line.direction)

    # replace the old lines with the new one
    self.lines.difference_update(lines)
    self.lines.add(main_line)
    for x, y in itertools.combinations(main_line.points, 2):
      if not self.num_identical(x, y):
        self.pair_to_line[x, y] = main_line
        self.pair_to_line[y, x] = main_line

    return True

  def force_concyclic(self, points, centers):
    """Adds a fact that the points are concyclic (with optional center)."""

    # find all merged circles / points on them
    stack = list(points)
    points = []
    points_set = set()
    circles = []
    circles_set = set()
    while stack:
      a = stack.pop()
      if a in points_set:
        continue
      for b, c in itertools.combinations(points, 2):
        if self.num_identical(a, b):
          continue
        if self.num_identical(a, c):
          continue
        if self.num_identical(b, c):
          continue
        circle = self.triple_to_circle.get((a, b, c))
        if circle is None or circle in circles_set:
          continue
        if not circles:
          if set(circle.points) >= set(points + stack) and set(
              circle.centers
          ) >= set(centers):
            return False  # already satisfied
        circles.append(circle)
        circles_set.add(circle)
        stack.extend(circle.points)
      points_set.add(a)
      points.append(a)

    # numerically construct the circle
    if circles:
      defining_points = circles[0].defining_points
      circle_value = circles[0].value
    else:
      defining_points = []
      for x in points:
        if not any(self.num_identical(x, y) for y in defining_points):
          defining_points.append(x)
          if len(defining_points) == 3:
            break
      if len(defining_points) <= 2:
        raise ValueError('Need at least three different points on a circle')
      if centers:
        circle_value = NumCircle(
            center=centers[0].value,
            r=ng.distance(centers[0].value, points[0].value),
        )
      else:
        p1, p2, p3 = (x.value for x in defining_points)
        circle_value = NumCircle.through(p1, p2, p3)

    if not all(circle_value.distance(x.value) ** 2 < ng.ATOM for x in points):
      print([circle_value.distance(x.value) ** 2 for x in points])
      points_str = ' '.join(map(str, points))
      if centers:
        centers_str = ' Centers: ' + ' '.join(map(str, centers))
      else:
        centers_str = ''
      raise ValueError(
          'Points not numerically concyclic: ' + points_str + centers_str
      )

    # collect centers
    centers = set(centers)
    for circle in circles:
      centers.update(circle.centers)
    centers = sorted(centers, key=lambda x: x.name)

    main_circle = FormalCircle(
        defining_points=defining_points,
        points=points,
        centers=centers,
        value=circle_value,
    )

    # implied angle equalities
    a, b, c = defining_points
    for x, y in itertools.combinations(points, 2):
      if self.num_identical(x, y):
        continue
      if x in (a, b, c):
        x, y = y, x
        if x in (a, b, c):
          continue
      if self.num_identical(x, c):
        y2 = b
      else:
        y2 = c
      ang = self.pair_to_dir[x, y2] - self.pair_to_dir[x, y]
      arc, _ = self.get_arc(main_circle, y, y2)
      self.elim_angle.force_zero(ang - arc)

    # equal distance from the center
    if centers:
      radius = self.get_dist_mul(points[0], centers[0])
      center = centers[0]
      for x in points[1:]:
        dist = self.get_dist_mul(x, center)
        self.elim_dist_mul.force_one(radius / dist)

    # Exchange circle in the database
    self.circles.difference_update(circles)
    self.circles.add(main_circle)
    for a in points:
      for b in points:
        if self.num_identical(a, b):
          continue
        for c in points:
          if self.num_identical(a, c):
            continue
          if self.num_identical(b, c):
            continue
          self.triple_to_circle[a, b, c] = main_circle

    return True

  def check_collinear(self, points):
    for a, b in itertools.combinations(points, 2):
      line = self.pair_to_line.get((a, b))
      if line is None:
        continue
      return set(points) <= set(line.points)

  def check_concyclic(self, points, centers=()):
    """Returns whether the points are known to be concyclic."""

    distinct_points = []
    for point in points:
      if any(self.num_identical(point, x) for x in distinct_points):
        continue
      distinct_points.append(point)
    if len(distinct_points) < 3:
      raise ValueError('Need at least three numerically distinct points')

    circle = self.triple_to_circle.get(tuple(distinct_points[:3]))

    if circle is None:
      return False
    if not set(centers) <= set(circle.centers):
      return False
    if not set(points) <= set(circle.points):
      return False

    return True

  ############# Point merging

  def force_equal_points(self, a, b):
    """Merges two given points (they are provably equal)."""
    a = self.point_subst[a]
    b = self.point_subst[b]
    if a == b:
      return False

    # merge in lines
    for line in list(self.lines):
      has_a = a in line.points
      has_b = b in line.points
      if has_a == has_b:
        continue
      points = list(line.points)
      if not has_a:
        points.append(a)
      else:
        points.append(b)
      self.force_collinear(points)

    for line in list(self.lines):
      if b in line.points:
        main_pair = line.main_pair
        direction = line.direction
        if b in main_pair:
          if b == main_pair[0]:
            main_pair = a, main_pair[1]
          else:
            main_pair = main_pair[0], a
        line2 = FormalLine(
            points=[x for x in line.points if x != b],
            main_pair=main_pair,
            direction=direction,
            value=line.value,
        )
        for x, y in itertools.permutations(line2.points, 2):
          if not self.num_identical(x, y):
            self.pair_to_line[x, y] = line2
        self.lines.remove(line)
        self.lines.add(line2)

    # merge in circles
    for circle in list(self.circles):
      has_a = a in circle.points
      has_b = b in circle.points
      if has_a == has_b:
        continue
      points = list(circle.points)
      if not has_a:
        points.append(a)
      else:
        points.append(b)
      self.force_concyclic(points, circle.centers)
    for circle in list(self.circles):
      if b in circle.points or b in circle.centers:
        defining_points = circle.defining_points
        if b in defining_points:
          defining_points = [(x if x != b else a) for x in defining_points]
        circle2 = FormalCircle(
            defining_points=defining_points,
            points=[x for x in circle.points if x != b],
            centers=[x for x in circle.centers if x != b],
            value=circle.value,
        )
        for x, y, z in itertools.permutations(circle2.points, 3):
          if self.num_identical(x, y):
            continue
          if self.num_identical(y, z):
            continue
          if self.num_identical(z, x):
            continue
          self.triple_to_circle[x, y, z] = circle2
        self.circles.remove(circle)
        self.circles.add(circle2)

    # merge in distances
    for x in self.points:
      if x == a or x == b:
        continue
      if not self.num_identical(x, a) and not self.num_identical(x, b):
        d1 = self.pair_to_dist_mul[x, a]
        d2 = self.pair_to_dist_mul[x, b]
        self.elim_dist_mul.force_one(d1 / d2)

    # remove 'b' from occuring in self.points

    self.point_subst = {
        x: y if y != b else a for x, y in self.point_subst.items()
    }

    self.points = [x for x in self.points if x != b]

  def check_equal_points(self, a, b):
    a = self.point_subst[a]
    b = self.point_subst[b]
    return a == b

  #######  low-level functions

  def update_cache(self):
    for a, b in itertools.combinations(self.points, 2):
      if self.num_identical(a, b):
        continue
      dist = self.get_dist_mul(a, b)
      self.dist_mul_cache[a, b] = dist
      self.dist_mul_cache[b, a] = dist
      direction = self.elim_angle.simplify(self.pair_to_dir[a, b])
      self.direction_cache[a, b] = direction
      self.direction_cache[b, a] = direction

  def get_dist_ratio(self, a, b, c, d):
    return self.dist_mul_cache[c, d] / self.dist_mul_cache[a, b]

  def get_point_angle(self, a, b, c, d):
    return self.direction_cache[c, d] - self.direction_cache[a, b]

  def get_dist_mul(self, a, b):
    dist_mul = self.pair_to_dist_mul[a, b]
    return self.elim_dist_mul.simplify(dist_mul)

  def get_dist_add(self, a, b):
    dist_add = self.pair_to_dist_add[a, b]
    return self.elim_dist_add.simplify(dist_add)

  def get_point_dir(self, a, b):
    return self.elim_angle.simplify(self.pair_to_dir[a, b])

  def get_arc(self, circle, a, b):
    c = next(
        c
        for c in circle.defining_points
        if not (self.num_identical(a, c) or self.num_identical(b, c))
    )
    ang = self.pair_to_dir[b, c] - self.pair_to_dir[a, c]
    return ang, c

  # debugging

  def lines_sanity_check(self):
    lines_set = set()
    for a, b in itertools.combinations(self.points, 2):
      if not self.num_identical(a, b):
        lines_set.add(self.pair_to_line[a, b])
    assert lines_set == self.lines
    for line in lines_set:
      for a, b in itertools.combinations(line.points, 2):
        if self.num_identical(a, b):
          continue
        assert line == self.pair_to_line[a, b]
        assert line == self.pair_to_line[b, a]
