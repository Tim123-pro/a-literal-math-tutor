"""Regression tests for the linear-combination representation."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))

from elimination import ElimLHS, LinComb


class LinCombStringTest(unittest.TestCase):
  def test_negative_unit_coefficient_uses_unary_minus(self):
    x = ElimLHS(1, "x")
    self.assertEqual(str(LinComb({x: -1})), "-x")

  def test_positive_unit_coefficient_has_no_prefix(self):
    x = ElimLHS(1, "x")
    self.assertEqual(str(LinComb({x: 1})), "x")

  def test_non_unit_negative_coefficient_is_preserved(self):
    x = ElimLHS(1, "x")
    from fractions import Fraction
    self.assertEqual(str(LinComb({x: Fraction(-3, 2)})), "-3/2*x")


if __name__ == "__main__":
  unittest.main()
