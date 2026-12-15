"""Regression tests for run_auto's deadline and cloned candidate states."""
import pathlib
import sys
import time
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "engine-src"))
import ag_runner
from parse import AGPoint, AGPredicate


class RunAutoDeadlineTests(unittest.TestCase):
    def setUp(self):
        ag_runner._AUTO_CACHE.clear()
        self.a = np.array([0.0, 0.0])
        self.b = np.array([2.0, 0.0])
        self.job = {
            "construction": "a = Pt(0, 0)\\nb = Pt(2, 0)",
            "points": ["a", "b"],
            "facts": "",
            "goal": "coll a h1 b",
            "seconds": 5,
            "limit": 5,
        }
        self.ctx = {
            "construction": self.job["construction"],
            "names": ["a", "b"],
            "P": {"a": self.a, "b": self.b},
            "preds": [],
            "coords": {"a": [0.0, 0.0], "b": [2.0, 0.0]},
        }
        self.candidate = {
            "construction": "h1 = Mid(a, b)",
            "points": ["h1"],
            "facts": "coll a h1 b",
            "name": "h1",
            "kind": "mid",
            "why": "midpoint",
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
        with (prepare, candidates, rank,
              patch.object(ag_runner.DDAR, "clone", autospec=True, side_effect=real_clone) as clone,
              patch.object(ag_runner, "budget_closure", side_effect=record_budget),
              patch.object(ag_runner, "_check", return_value=(False, AGPredicate("coll", [], [])))):
            result = ag_runner.run_auto(self.job)
        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(result["tried"], 0)
        closure.assert_not_called()

    def test_candidate_uses_clone_and_respects_absolute_deadline(self):
        prepare, candidates, rank = self._patch_search()
        durations = []
        real_clone = ag_runner.DDAR.clone

        def record_budget(_ddar, seconds):
            durations.append(seconds)
            return False

        with prepare, candidates, rank, \\
             patch.object(ag_runner.DDAR, "clone", autospec=True, side_effect=real_clone) as clone, \\
             patch.object(ag_runner, "budget_closure", side_effect=record_budget), \\
             patch.object(ag_runner, "_check", return_value=(False, AGPredicate("coll", [], []))):
            result = ag_runner.run_auto(self.job)

        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(result["tried"], 1)
        clone.assert_called_once()
        self.assertEqual(len(durations), 2)  # base closure, then candidate closure\n        self.assertTrue(all(value > 0 for value in durations))\n        self.assertTrue(all(value <= 5 for value in durations))


if __name__ == "__main__":
    unittest.main()
