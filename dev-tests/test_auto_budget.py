"""Regression tests for run_auto's caller-supplied wall-clock deadline."""
import sys
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, "engine-src")
import ag_runner


class RunAutoDeadlineTests(unittest.TestCase):
    def setUp(self):
        ag_runner._AUTO_CACHE.clear()
        self.job = {
            "construction": "a = Pt(0, 0)\nb = Pt(1, 0)",
            "points": ["a", "b"],
            "facts": "",
            "goal": "coll a b c",
            "seconds": 5,
            "limit": 5,
        }
        self.candidate = {
            "construction": "h1 = Mid(a, b)",
            "points": ["h1"],
            "facts": "coll a h1 b",
            "name": "h1",
            "why": "midpoint",
        }

    def _patch_search(self):
        return (
            patch.object(ag_runner, "_prepare", return_value=({"P": {}, "preds": []}, None)),
            patch.object(ag_runner, "candidates", return_value=[self.candidate]),
            patch.object(ag_runner, "_rank", side_effect=lambda c, *_: c),
        )

    def test_short_limit_does_not_start_a_candidate(self):
        self.job["limit"] = 0.5
        prepare, candidates, rank = self._patch_search()
        with prepare, candidates, rank, patch.object(ag_runner, "run") as run:
            result = ag_runner.run_auto(self.job)
        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(result["tried"], 0)
        run.assert_not_called()

    def test_candidate_receives_absolute_deadline(self):
        calls = []
        prepare, candidates, rank = self._patch_search()

        def fake_run(subjob):
            calls.append(subjob)
            return {"status": "not_proven"}

        with prepare, candidates, rank, patch.object(ag_runner, "run", side_effect=fake_run):
            result = ag_runner.run_auto(self.job)

        self.assertEqual(result["status"], "not_proven")
        self.assertEqual(len(calls), 1)
        self.assertIsInstance(calls[0].get("_deadline"), float)
        self.assertGreater(calls[0]["_deadline"], time.monotonic())
        self.assertLessEqual(calls[0]["closure_seconds"], 5)


if __name__ == "__main__":
    unittest.main()
