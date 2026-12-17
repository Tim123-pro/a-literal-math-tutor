"""Exact symbolic locus regressions using rational parametrisations."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import alg_runner


class SymbolicLocusTests(unittest.TestCase):
    def test_unit_circle_is_eliminated_exactly(self):
        out = alg_runner.run({
            "params": ["t"], "domain": {"t": [-2, 2]},
            "model": "P = unit(t)", "goal": "0", "kind": "locus",
            "points": ["P"], "move": "t", "locus_point": "P", "seconds": 8,
        })
        # the page reads status "locus", curve, centre, radius and the trace: kept; the exact equation is added
        self.assertEqual(out["status"], "locus")
        self.assertEqual(out["curve"], "circle")
        self.assertTrue(out.get("trace"))
        self.assertIn("X^{2} + Y^{2} - 1", out["exact_equation"])
        self.assertTrue(out["verification"]["exact_substitution"])

    def test_parabola_is_eliminated_exactly(self):
        out = alg_runner.run({
            "params": ["t"], "domain": {"t": [-3, 3]},
            "model": "P = (t, t**2)", "goal": "0", "kind": "locus",
            "points": ["P"], "move": "t", "locus_point": "P", "seconds": 8,
        })
        self.assertEqual(out["status"], "locus")
        self.assertEqual(out["curve"], "parabola")
        self.assertIn("X^{2} - Y", out["exact_equation"])

    def test_other_parameters_require_exact_fixed_values(self):
        out = alg_runner.run({
            "params": ["t", "a"], "domain": {"t": [-2, 2], "a": [1, 3]},
            "model": "P = (t, a*t**2)", "goal": "0", "kind": "locus",
            "points": ["P"], "move": "t", "locus_point": "P",
            "locus_fixed": {"a": "2"}, "seconds": 8,
        })
        self.assertEqual(out["status"], "locus")
        self.assertIn("2 X^{2} - Y", out["exact_equation"])

    def test_float_fixed_parameter_is_not_promoted_to_exact(self):
        out = alg_runner.run({
            "params": ["t", "a"], "domain": {"t": [-2, 2], "a": [1, 3]},
            "model": "P = (t, a*t**2)", "goal": "0", "kind": "locus",
            "points": ["P"], "move": "t", "locus_point": "P",
            "locus_fixed": {"a": 2.0}, "seconds": 8,
        })
        self.assertEqual(out["status"], "locus")
        self.assertNotIn("exact_equation", out)


if __name__ == "__main__":
    unittest.main()
