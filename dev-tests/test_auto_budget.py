"""Regression tests for run_auto deadlines and cloned candidate states."""
import pathlib
import sys
import unittest
from unittest.mock import patch
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import ag_runner
from parse import AGPredicate

class RunAutoDeadlineTests(unittest.TestCase):
    def setUp(self):
        ag_runner._AUTO_CACHE.clear()
        self.job = {
            "construction": "a = Pt(0, 0)\\nb = Pt(2, 0)",
            "points": ["a", "b"],
            "facts": "",
            "goal": "coll a h1 b",
            "seconds": 5,
            "limit": 5,
        }
        self.ctx = {
            "names": ["a", "b"],
            "P": {"a": np.array([0.0, 0.0]), "b": np.array([2.0, 0.0])},
            "preds": [],
            "coords": {"a": [0.0, 0.0], "b": [2.0, 0.0]},
        }
        self.candidate = {
            "construction": "h1 = Mid(a, b)", "points": ["h1"],
            "facts": "coll a h1 b", "name": "h1", "kind": "mid", "why": "midpoint",
        }

    def _patch_search(self):
        return (
            patch.object(ag_runner, "_prepare", return_value=(self.ctx, None)),
            patch.object(ag_runner, "candidates", return_value=[self.candidate]),
            patch.object(ag_runner, "_rank", side_effect=lambda c, *_: c),
        )

    def test_short_limit_does_not_start_a_candidate(self):
        self.job["limit"] = 0.5
        prepare, candidates, rank = self._patch_search()
        with (prepare, candidates, rank, patch.object(ag_runner, "budget_closure") as closure):
            result = ag_runner.run_auto(self.job)
        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(result["tried"], 0)
        closure.assert_not_called()

    def test_candidate_generation_includes_external_tangents(self):
        points = {
            "o": np.array([0.0, 0.0]),
            "a": np.array([1.0, 0.0]),
            "b": np.array([0.0, 1.0]),
            "c": np.array([-1.0, 0.0]),
            "p": np.array([3.0, 0.0]),
        }
        preds = ["cong o a o b", "cong o a o c"]
        found = ag_runner.candidates({"goal": "perp o a p a"}, points, preds)
        tangents = [item for item in found if item["kind"] == "tangent"]
        self.assertEqual(len(tangents), 2)
        for item in tangents:
            env = dict(ag_runner.HELPERS)
            env.update(points)
            exec(item["construction"], env)
            coords = dict(points)
            coords[item["name"]] = ag_runner._p(env[item["name"]])
            parsed = [ag_runner._parse_checked(fact, coords)
                      for fact in ag_runner._split_preds(item["facts"])]
            self.assertTrue(all(ag_runner.numeric_holds(pred, coords) for pred in parsed), item)

    def test_circle_intersection_candidates_have_valid_facts(self):
        points = {
            "o1": np.array([0.0, 0.0]),
            "a": np.array([2.0, 0.0]),
            "b": np.array([0.0, 2.0]),
            "o2": np.array([3.0, 0.0]),
            "c": np.array([3.0, 2.0]),
            "d": np.array([1.0, 0.0]),
        }
        preds = ["cong o1 a o1 b", "cong o2 c o2 d"]
        found = ag_runner.candidates({"goal": "perp o1 a o2 c"}, points, preds)
        intersections = [item for item in found if item["kind"] == "cc"]
        self.assertTrue(intersections)
        for item in intersections:
            env = dict(ag_runner.HELPERS)
            env.update(points)
            exec(item["construction"], env)
            coords = dict(points)
            coords[item["name"]] = ag_runner._p(env[item["name"]])
            parsed = [ag_runner._parse_checked(fact, coords)
                      for fact in ag_runner._split_preds(item["facts"])]
            self.assertTrue(all(ag_runner.numeric_holds(pred, coords) for pred in parsed), item)

    def test_triangle_candidates_have_numerically_valid_facts(self):
        points = {
            "a": np.array([0.0, 0.0]),
            "b": np.array([4.0, 0.0]),
            "c": np.array([1.0, 3.0]),
        }
        found = ag_runner.candidates({"goal": "perp a b b c"}, points, ["cyclic a b c"])
        for kind in ("orth", "inc", "bis"):
            selected = [item for item in found if item["kind"] == kind]
            self.assertTrue(selected, "missing candidate kind " + kind)
            for item in selected:
                env = dict(ag_runner.HELPERS)
                env.update(points)
                exec(item["construction"], env)
                coords = dict(points)
                coords[item["name"]] = ag_runner._p(env[item["name"]])
                facts = ag_runner._split_preds(item["facts"])
                parsed = [ag_runner._parse_checked(fact, coords) for fact in facts]
                self.assertTrue(all(ag_runner.numeric_holds(pred, coords) for pred in parsed), item)

    def test_run_auto_reuses_base_closure_across_slices(self):
        prepare, _, _ = self._patch_search()
        second = {
            "construction": "h2 = ReflectPoint(a, b)", "points": ["h2"],
            "facts": "coll a b h2", "name": "h2", "kind": "refl", "why": "reflection",
        }
        first = dict(self.candidate)
        first["_value"] = [1.0, 0.0]
        second["_value"] = [4.0, 0.0]
        calls = []
        clock = [0.0]
        def monotonic():
            return clock[0]
        def record_budget(_ddar, seconds):
            calls.append(seconds)
            if len(calls) == 2:
                clock[0] = 5.1
            return True
        with (prepare,
              patch.object(ag_runner, "candidates", return_value=[first, second]),
              patch.object(ag_runner, "_rank", side_effect=lambda c, *_: c),
              patch.object(ag_runner, "budget_closure", side_effect=record_budget),
              patch.object(ag_runner.time, "monotonic", side_effect=monotonic),
              patch.object(ag_runner, "_check", return_value=(False, AGPredicate("coll", [], [])))):
            first_result = ag_runner.run_auto(dict(self.job, seconds=5, limit=5, start=0))
            second_result = ag_runner.run_auto(dict(self.job, seconds=5, limit=5, start=1))
        self.assertEqual(first_result["tried"], 1)
        self.assertEqual(second_result["tried"], 1)
        # One base closure plus one closure for each candidate; the base is not
        # recomputed when the app requests the next search slice.
        self.assertEqual(len(calls), 3)

    def test_rank_caches_candidate_coordinates(self):
        candidate = {
            "construction": "h = Mid(a, b)", "name": "h",
            "facts": "coll a h b", "kind": "mid", "why": "midpoint",
        }
        ranked = ag_runner._rank([candidate], self.ctx["P"], ["a", "b"])
        self.assertEqual(len(ranked), 1)
        self.assertEqual(ranked[0]["_value"], [1.0, 0.0])

    def test_candidate_cache_key_includes_geometry_coordinates(self):
        moved = {
            **self.ctx,
            "P": {"a": np.array([0.0, 0.0]), "b": np.array([3.0, 0.0])},
            "coords": {"a": [0.0, 0.0], "b": [3.0, 0.0]},
        }
        with (patch.object(ag_runner, "_prepare", side_effect=[(self.ctx, None), (moved, None)]),
              patch.object(ag_runner, "candidates", return_value=[]) as candidates,
              patch.object(ag_runner, "_rank", side_effect=lambda c, *_: c),
              patch.object(ag_runner, "budget_closure", return_value=True)):
            ag_runner.run_auto(self.job)
            ag_runner.run_auto(self.job)
        self.assertEqual(candidates.call_count, 2)

    def test_candidate_uses_clone_and_respects_absolute_deadline(self):
        prepare, candidates, rank = self._patch_search()
        durations = []
        real_clone = ag_runner.DDAR.clone
        def record_budget(_ddar, seconds):
            durations.append(seconds)
            return False
        with (prepare, candidates, rank,
              patch.object(ag_runner.DDAR, "clone", autospec=True, side_effect=real_clone) as clone,
              patch.object(ag_runner, "budget_closure", side_effect=record_budget),
              patch.object(ag_runner, "_check", return_value=(False, AGPredicate("coll", [], [])))):
            result = ag_runner.run_auto(self.job)
        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(result["tried"], 1)
        clone.assert_called_once()
        self.assertEqual(len(durations), 2)
        self.assertTrue(all(value > 0 for value in durations))
        self.assertTrue(all(value <= 5 for value in durations))

if __name__ == "__main__":
    unittest.main()
