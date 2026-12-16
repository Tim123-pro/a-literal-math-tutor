"""Regression tests for exact matrix powering of linear recurrences."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import sympy as sp
import solver


class Result:
    def __init__(self):
        self.out = {}
        self.methods = []
        self.notes = []

    def method(self, name, status, started, info=""):
        self.methods.append((name, status, info))

    def set(self, **kwargs):
        self.out.update(kwargs)

    def note(self, message):
        self.notes.append(message)


class SequenceMatrixTests(unittest.TestCase):
    def test_large_linear_recurrence_uses_exact_matrix_powering(self):
        result = Result()
        solver.sequence(
            {
                "recurrence": "a(n) = 2*a(n-1) + a(n-2)",
                "initial": {"a(0)": 1, "a(1)": 1},
                "goal": "a(10000)",
            },
            result,
            6.0,
        )
        previous, current = 1, 1
        for _ in range(2, 10001):
            previous, current = current, 2 * current + previous
        expected = current
        self.assertEqual(result.out["status"], "value_exact")
        self.assertTrue(result.out["matrix_exponentiation"])
        self.assertEqual(result.out["value"], str(expected)[:400] + "…")
        self.assertTrue(any(name == "exact matrix exponentiation" for name, _, _ in result.methods))

    def test_huge_exact_term_uses_compact_matrix_expression(self):
        result = Result()
        solver.sequence(
            {
                "recurrence": "a(n) = 2*a(n-1) + a(n-2)",
                "initial": {"a(0)": 1, "a(1)": 1},
                "goal": "a(30000)",
            },
            result,
            6.0,
        )
        self.assertEqual(result.out["status"], "value_exact")
        self.assertTrue(result.out["matrix_exponentiation"])
        self.assertGreater(result.out["value_digits"], 4000)
        self.assertTrue(result.out["value"].endswith("…"))
        self.assertIn(r"\left(", result.out["matrix_expression"])
        self.assertIn(r"\right)_1", result.out["matrix_expression"])

    def test_affine_constant_recurrence_is_supported(self):
        result = Result()
        solver.sequence(
            {
                "recurrence": "a(n) = 2*a(n-1) + 1",
                "initial": {"a(0)": 0},
                "goal": "a(10000)",
            },
            result,
            6.0,
        )
        self.assertEqual(result.out["status"], "value_exact")
        self.assertTrue(result.out["matrix_exponentiation"])
        self.assertEqual(result.out["value"], str(2 ** 10000 - 1)[:400] + "…")

    def test_rational_coefficients_remain_exact(self):
        from fractions import Fraction

        result = Result()
        solver.sequence(
            {
                "recurrence": "a(n) = a(n-1)/2 + a(n-2)/3 + 1/7",
                "initial": {"a(0)": "1/2", "a(1)": "1/3"},
                "goal": "a(6000)",
            },
            result,
            6.0,
        )
        previous, current = Fraction(1, 2), Fraction(1, 3)
        for _ in range(2, 6001):
            previous, current = current, current / 2 + previous / 3 + Fraction(1, 7)
        self.assertTrue(result.out["matrix_exponentiation"])
        self.assertEqual(result.out["value"], solver._exact_preview(current)[0])

    def test_nonlinear_recurrence_is_not_matrix_linearised(self):
        u1, u2 = sp.symbols("u1 u2")
        self.assertIsNone(solver._constant_linear_recurrence(u1 * u2, [1, 2], {1: u1, 2: u2}))
        self.assertIsNone(solver._constant_linear_recurrence(3 * u1 + sp.Symbol("n"), [1], {1: u1}))

    def test_direct_cycle_detection_still_handles_modular_recurrences(self):
        result = Result()
        solver.sequence(
            {
                "recurrence": "a(n) = Mod(a(n-1) + 1, 3)",
                "initial": {"a(0)": 0},
                "goal": "a(1000000000)",
            },
            result,
            6.0,
        )
        self.assertEqual(result.out["status"], "value_exact")
        self.assertFalse(result.out.get("matrix_exponentiation", False))
        self.assertEqual(result.out["value"], "1")
        self.assertEqual(result.out["period"], 3)


if __name__ == "__main__":
    unittest.main()
