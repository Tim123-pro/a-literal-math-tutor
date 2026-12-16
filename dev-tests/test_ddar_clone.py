"""Regression tests for DDAR cloning, extension, and circle deductions."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))

import numpy as np
from parse import AGPoint, AGPredicate
from ddar import DDAR


class DDARCloneTest(unittest.TestCase):
  def setUp(self):
    self.a = AGPoint("A", np.array([0.0, 0.0]))
    self.b = AGPoint("B", np.array([1.0, 0.0]))
    self.c = AGPoint("C", np.array([0.0, 1.0]))
    self.d = AGPoint("D", np.array([1.0, 1.0]))
    self.ddar = DDAR([self.a, self.b, self.c, self.d])

  def test_line_aliases_are_preserved_and_isolated(self):
    e = AGPoint("E", np.array([2.0, 0.0]))
    self.ddar.add_points([e])
    self.ddar.force_collinear([self.a, self.b, e])
    clone = self.ddar.clone()
    line = clone.pair_to_line[self.a, self.b]
    self.assertIs(line, clone.pair_to_line[self.b, self.a])
    self.assertIn(line, clone.lines)
    self.assertIsNot(line, self.ddar.pair_to_line[self.a, self.b])
    self.assertIsNot(clone.lines, self.ddar.lines)

  def test_circle_aliases_are_preserved_and_isolated(self):
    self.ddar.force_concyclic([self.a, self.b, self.c, self.d], ())
    clone = self.ddar.clone()
    self.assertEqual(len(clone.circles), len(self.ddar.circles))
    for triple, circle in self.ddar.triple_to_circle.items():
      copied = clone.triple_to_circle[triple]
      self.assertIsNot(copied, circle)
      self.assertIn(copied, clone.circles)

  def test_add_points_preserves_existing_state_and_initialises_new_pairs(self):
    clone = self.ddar.clone()
    e = AGPoint("E", np.array([2.0, 2.0]))
    old_line = clone.pair_to_line[self.a, self.b]
    clone.add_points([e])
    self.assertIs(clone.pair_to_line[self.a, self.b], old_line)
    self.assertIs(clone.pair_to_line[e, self.a], clone.pair_to_line[self.a, e])
    self.assertIn(e, clone.points)
    self.assertIn((e, self.a), clone.pair_to_dist_mul)
    self.assertIn((e, self.a), clone.pair_to_dist_add)
    self.assertIn((e, self.a), clone.pair_to_dir)
    self.assertNotIn(e, self.ddar.points)

  def test_add_points_rejects_duplicate_names_and_coincident_points(self):
    clone = self.ddar.clone()
    with self.assertRaises(ValueError):
      clone.add_points([AGPoint("A", np.array([3.0, 3.0]))])
    with self.assertRaises(ValueError):
      clone.add_points([AGPoint("E", self.a.value.copy())])

  def test_add_points_batch_validation_is_atomic_and_accepts_iterators(self):
    clone = self.ddar.clone()
    original_points = list(clone.points)
    original_pair_count = len(clone.pair_to_line)
    first = AGPoint("E", np.array([2.0, 2.0]))
    second = AGPoint("F", np.array([2.0, 2.0]))
    with self.assertRaises(ValueError):
      clone.add_points([first, second])
    self.assertEqual(clone.points, original_points)
    self.assertEqual(len(clone.pair_to_line), original_pair_count)
    clone.add_points(iter([first]))
    self.assertIn(first, clone.points)
    self.assertIn((first, self.a), clone.pair_to_line)

  def test_power_of_point_infers_secant_product(self):
    a = AGPoint("A", np.array([1.0, 0.0]))
    b = AGPoint("B", np.array([-1.0, 0.0]))
    c = AGPoint("C", np.array([0.0, 1.0]))
    d = AGPoint("D", np.array([0.0, -1.0]))
    p = AGPoint("P", np.array([0.0, 0.0]))
    ddar = DDAR([a, b, c, d, p])
    ddar.force_concyclic([a, b, c, d], ())
    ddar.force_collinear([a, p, b])
    ddar.force_collinear([c, p, d])
    self.assertTrue(ddar.search_power_of_point())
    relation = (ddar.get_dist_mul(p, a) * ddar.get_dist_mul(p, b)
                / (ddar.get_dist_mul(p, c) * ddar.get_dist_mul(p, d)))
    self.assertTrue(ddar.elim_dist_mul.simplify(relation).is_one())

  def test_tangent_chord_theorem_is_deduced(self):
    o = AGPoint("O", np.array([0.0, 0.0]))
    a = AGPoint("A", np.array([1.0, 0.0]))
    b = AGPoint("B", np.array([0.0, 1.0]))
    c = AGPoint("C", np.array([-1.0, 0.0]))
    p = AGPoint("P", np.array([1.0, 1.0]))
    ddar = DDAR([o, a, b, c, p])
    ddar.force_concyclic([a, b, c], [o])
    ddar.force_collinear([a, p])
    ddar.force_pred(AGPredicate("perp", [o, a, p, a], []))
    self.assertTrue(ddar.search_tangent_chord())
    angle = (
        ddar.pair_to_dir[a, b] - ddar.pair_to_dir[p, a]
        - ddar.pair_to_dir[c, b] + ddar.pair_to_dir[c, a]
    )
    self.assertTrue(ddar.elim_angle.simplify(angle).is_zero())

  def test_elimination_state_is_independent(self):
    clone = self.ddar.clone()
    self.assertIsNot(clone.elim_dist_mul.core, self.ddar.elim_dist_mul.core)
    clone.force_pred(AGPredicate("cong", [self.a, self.b, self.a, self.c], []))
    self.assertEqual(self.ddar.elim_dist_mul.core.instantiated, {})


if __name__ == "__main__":
  unittest.main()
