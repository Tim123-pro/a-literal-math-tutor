"""Exact parameter decomposition regressions for rational univariate equations."""

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import solver


def run_parameter(task):
    result = solver.Result(task)
    solver.parameter(task, result, 12.0)
    return result.out


class ExactParameterDecompositionTests(unittest.TestCase):
    def test_square_root_parameter_has_solution_on_nonnegative_half_line(self):
        out = run_parameter({
            "id": "p1", "kind": "parameter", "vars": ["x", "m"],
            "param": "m", "goal": "x**2 - m = 0", "want": "has_solution",
        })
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval(0, oo)")
        self.assertTrue(out["verification"]["exact"])
        self.assertIn("discriminant", " ".join(sum(out["critical_sources"].values(), [])))

    def test_unique_root_is_only_at_discriminant_zero(self):
        out = run_parameter({
            "id": "p2", "kind": "parameter", "vars": ["x", "m"],
            "param": "m", "goal": "x**2 - m = 0", "want": "unique",
        })
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "{0}")

    def test_denominator_root_collision_is_a_critical_parameter(self):
        out = run_parameter({
            "id": "p3", "kind": "parameter", "vars": ["x", "m"],
            "param": "m", "goal": "(x**2 - m)/(x - 1) = 0", "want": "count", "count": 1,
        })
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "{0, 1}")
        self.assertIn("resultant", " ".join(sum(out["critical_sources"].values(), [])))

    def test_leading_coefficient_zero_is_not_lost(self):
        out = run_parameter({
            "id": "p4", "kind": "parameter", "vars": ["x", "m"],
            "param": "m", "goal": "m*x - 1 = 0", "want": "has_solution",
        })
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Union(Interval.open(-oo, 0), Interval.open(0, oo))")
        self.assertIn("leading coefficient", " ".join(sum(out["critical_sources"].values(), [])))

    def test_positive_domain_boundary_is_a_critical_parameter(self):
        out = run_parameter({
            "id": "p5", "kind": "parameter", "vars": ["x:positive", "m"],
            "param": "m", "goal": "x - m = 0", "want": "has_solution",
        })
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval.open(0, oo)")
        self.assertIn("domain boundary", " ".join(sum(out["critical_sources"].values(), [])))

    # review (Claude): inequalities "for all x" / "for some x", and givens that only bound x
    def test_inequality_for_all_x_is_exact(self):
        out = run_parameter({"id": "p6", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 + m*x + 1 >= 0", "want": "all_x"})
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval(-2, 2)")

    def test_strict_inequality_for_all_x(self):
        out = run_parameter({"id": "p7", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "m*x**2 - 2*x + m > 0", "want": "all_x"})
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval.open(1, oo)")

    def test_inequality_for_some_x(self):
        out = run_parameter({"id": "p8", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 - 2*x + m <= 0", "want": "has_solution"})
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval(-oo, 1)")

    def test_inequality_on_a_given_half_line(self):
        out = run_parameter({"id": "p9", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 - m*x + 1 >= 0", "given": ["x > 0"], "want": "all_x"})
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval(-oo, 2)")

    def test_two_roots_in_a_given_interval(self):
        out = run_parameter({"id": "p10", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 - 4*x + m = 0", "given": ["x >= 0", "x <= 3"], "want": "count", "count": 2})
        self.assertEqual(out["status"], "solved_exact")
        self.assertEqual(out["set"], "Interval.Ropen(3, 4)")

    def test_irrational_critical_values_keep_the_scan(self):
        # critical values ±2*sqrt(2): the inequality decomposition is for rational ones only
        out = run_parameter({"id": "p11", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 + m*x + 2 >= 0", "want": "all_x"})
        self.assertIn(out["status"], ("solved_recognised", "solved_numeric"))

    def test_given_that_is_not_a_bound_keeps_the_old_path(self):
        out = run_parameter({"id": "p12", "kind": "parameter", "vars": ["x"], "param": "m",
                             "goal": "x**2 - m = 0", "given": ["x**2 >= 1"], "want": "has_solution"})
        self.assertNotIn("decomposition", " ".join(x["name"] for x in out.get("methods", [])))


if __name__ == "__main__":
    unittest.main()
