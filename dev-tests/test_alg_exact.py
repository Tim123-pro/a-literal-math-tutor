"""Soundness regressions for the algebraic inequality certificate engine."""

import pathlib
import sys
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import sympy as sp
import alg_runner


class FixedRandom:
    def uniform(self, _lo, _hi):
        # Deliberately repeats x=1: sampled rewrite checks can be fooled by
        # expressions that agree at this point but differ elsewhere.
        return 1.0


class ExactCertificateTests(unittest.TestCase):
    def test_rewritten_goal_requires_exact_equivalence(self):
        a = sp.Symbol("a", real=True)
        result = alg_runner.certify(
            {
                "vars": ["x"],
                "subs": {"a": "x"},
                "expr": "(x - 1)**2",
            },
            a - 1,
            {"a": a},
            {"a": (0.1, 2.0)},
            time.time() + 5,
            FixedRandom(),
        )
        self.assertEqual(result["cert_status"], "mismatch")

    def test_affine_positive_substitution_covers_positive_box(self):
        a, b = sp.symbols("a b", real=True)
        x, y = sp.symbols("x y", positive=True)
        covers = alg_runner._cert_covers_domain(
            a + b,
            {a: x, b: y},
            {"a": a, "b": b},
            [x, y],
            {"a": (0.05, 3.0), "b": (0.1, 4.0)},
            time.time() + 5,
        )
        self.assertTrue(covers)

    def test_triangle_substitution_does_not_claim_full_positive_box(self):
        a, b, c = sp.symbols("a b c", real=True)
        x, y, z = sp.symbols("x y z", positive=True)
        covers = alg_runner._cert_covers_domain(
            a * b * c,
            {a: y + z, b: z + x, c: x + y},
            {"a": a, "b": b, "c": c},
            [x, y, z],
            {"a": (0.05, 3.0), "b": (0.05, 3.0), "c": (0.05, 3.0)},
            time.time() + 5,
        )
        self.assertFalse(covers)

    def _run_with(self, cover):
        job = {
            "params": ["x"],
            "domain": {"x": [-1, 1]},
            "model": "",
            "goal": "x**2 + 1",
            "kind": "inequality",
            "seconds": 3,
            "cert": {"vars": ["t"], "subs": {"x": "t"}},
        }
        certificate = {"cert_status": "proven", "cert_method": "positive_coefficients", "cert_cover": dict(cover)}
        with patch.object(alg_runner, "certify", return_value=certificate):
            return alg_runner.run(job)

    def test_sampled_figures_all_covered_is_proven(self):
        # e.g. the Ravi substitution: it covers exactly the triangles (the problem's figures), not a box
        result = self._run_with({"samples": 40, "outside": 0, "covers_domain": False})
        self.assertEqual(result["cert_status"], "proven")
        self.assertEqual(result["status"], "proven")
        self.assertEqual(result["cert_cover"]["covers"], "sampled")

    def test_uncovered_sampled_figure_is_partial(self):
        result = self._run_with({"samples": 40, "outside": 3, "covers_domain": False})
        self.assertEqual(result["cert_status"], "partial_cover")
        self.assertEqual(result["status"], "holds_numerically")

    def test_no_coverage_evidence_is_partial(self):
        result = self._run_with({"samples": 0, "outside": 0, "covers_domain": False})
        self.assertEqual(result["cert_status"], "partial_cover")
        self.assertEqual(result["status"], "holds_numerically")

    def test_identity_substitution_covers_box_starting_at_zero(self):
        a = sp.Symbol("a", real=True)
        x = sp.Symbol("x", positive=True)
        self.assertTrue(alg_runner._cert_covers_domain(a, {a: x}, {"a": a}, [x], {"a": (0.0, 3.0)}, time.time() + 5))


    def test_ravi_substitution_proves_imo_1964_on_triangles(self):
        # Regression: with the box-only coverage rule this true triangle inequality was never "proven".
        job = {"params": ["a", "b", "c"], "domain": {"a": [0.2, 3], "b": [0.2, 3], "c": [0.2, 3]},
               "model": "A = P(0, 0)\nB = P(c, 0)\nxc = (b**2 + c**2 - a**2)/(2*c)\nC = P(xc, sqrt(b**2 - xc**2))",
               "points": ["A", "B", "C"],
               "goal": "3*a*b*c - (a**2*(b+c-a) + b**2*(c+a-b) + c**2*(a+b-c))",
               "kind": "inequality", "seconds": 20,
               "cert": {"vars": ["x", "y", "z"], "subs": {"a": "y+z", "b": "z+x", "c": "x+y"}}}
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            result = alg_runner.run(job)
        self.assertEqual(result["status"], "proven")
        self.assertEqual(result["cert_cover"]["covers"], "sampled")


if __name__ == "__main__":
    unittest.main()
