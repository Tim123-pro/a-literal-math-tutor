"""Regression tests for linear combinations and elimination cloning."""

import pathlib
import sys
import unittest
from fractions import Fraction

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))

from elimination import ElimCore, ElimLHS, LinComb


class LinCombStringTest(unittest.TestCase):
  def test_negative_unit_coefficient_uses_unary_minus(self):
    x = ElimLHS(1, "x")
    self.assertEqual(str(LinComb({x: -1})), "-x")

  def test_positive_unit_coefficient_has_no_prefix(self):
    x = ElimLHS(1, "x")
    self.assertEqual(str(LinComb({x: 1})), "x")

  def test_non_unit_negative_coefficient_is_preserved(self):
    x = ElimLHS(1, "x")
    self.assertEqual(str(LinComb({x: Fraction(-3, 2)})), "-3/2*x")


class ElimCoreCloneTest(unittest.TestCase):
  def test_clone_is_independent_and_preserves_usage_index(self):
    x = ElimLHS(1, "x")
    y = ElimLHS(2, "y")

    original = ElimCore()
    self.assertTrue(original.add_constraint(LinComb({x: 1, y: -1})))
    self.assertEqual(original.free_to_usage[y], {x})

    cloned = original.clone()
    self.assertIsNot(cloned.instantiated[x], original.instantiated[x])
    self.assertIsNot(cloned.free_to_usage[y], original.free_to_usage[y])

    # Eliminate y only in the clone. This must update its dependent equation
    # without mutating the original core or its reverse-usage index.
    self.assertTrue(cloned.add_constraint(LinComb({y: 1})))
    self.assertEqual(cloned.simplify(LinComb.singleton(x)).d, {})
    self.assertEqual(original.simplify(LinComb.singleton(x)).d, {y: Fraction(1)})
    self.assertEqual(original.free_to_usage[y], {x})
    self.assertEqual(cloned.free_to_usage[y], set())


if __name__ == "__main__":
  unittest.main()
