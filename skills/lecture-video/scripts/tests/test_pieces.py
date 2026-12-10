"""場面ごとの映像片の割り当てとキャッシュキーのテスト。

  python -m unittest discover -s scripts/tests   (scripts/ の親から)
  python -m unittest discover -s tests            (scripts/ から)
"""
import copy
import math
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pieces  # noqa: E402

FPS = 30


def make_tl(spec, fps=FPS):
    """spec: [(場面, 段階, 音声秒, 無音秒), ...] から時刻表を作る。"""
    segs, t = [], 0.0
    for i, (scene, step, a, p) in enumerate(spec):
        segs.append({"id": f"s{i:03d}", "scene": scene, "step": step, "chapter": "c", "anim": None,
                     "text": f"文面{scene}{step}", "start": t, "audio_end": t + a, "end": t + a + p,
                     "subs": [{"start": t, "end": t + a + p, "lines": [f"文面{scene}{step}"]}]})
        t += a + p
    return {"fps": fps, "duration": t, "frames": math.ceil(t * fps), "segments": segs}


SPEC = [("a", 1, 3.17, 0.8), ("a", 2, 4.21, 0.6), ("b", 1, 2.333, 0.6), ("a", 1, 1.9, 0.6), ("c", 1, 5.05, 3.0)]


class PlanTest(unittest.TestCase):
    def check_plan(self, tl):
        plan = pieces.plan_pieces(tl)
        self.assertTrue(plan)
        self.assertEqual(plan[0]["f0"], 0)
        self.assertEqual(plan[-1]["f1"], tl["frames"])
        for a, b in zip(plan, plan[1:]):
            self.assertEqual(a["f1"], b["f0"], "隙間か重なりがある")
        for p in plan:
            self.assertGreater(p["f1"], p["f0"])
        self.assertEqual(sum(p["f1"] - p["f0"] for p in plan), tl["frames"])
        return plan

    def test_contiguous_and_sum(self):
        tl = make_tl(SPEC)
        plan = self.check_plan(tl)
        # 同じ場面でも連続していなければ別の片 (a, b, a, c)
        self.assertEqual([p["scene"] for p in plan], ["a", "b", "a", "c"])
        # 連続する同じ場面は1つの片 (a の段階 1,2)
        self.assertEqual((plan[0]["seg_lo"], plan[0]["seg_hi"]), (0, 2))

    def test_starts_on_rounded_frame(self):
        tl = make_tl(SPEC)
        plan = pieces.plan_pieces(tl)
        for p in plan[1:]:
            self.assertEqual(p["f0"], round(tl["segments"][p["seg_lo"]]["start"] * FPS))

    def test_av_gap_within_one_frame(self):
        tl = make_tl(SPEC)
        frames = sum(p["f1"] - p["f0"] for p in pieces.plan_pieces(tl))
        self.assertLessEqual(abs(frames / FPS - tl["duration"]), 1 / FPS)

    def test_many_random_timelines(self):
        import random
        rnd = random.Random(1)
        for _ in range(200):
            spec = [(rnd.choice("abc"), rnd.randint(1, 5), rnd.uniform(0.01, 6), rnd.uniform(0, 3))
                    for _ in range(rnd.randint(1, 15))]
            self.check_plan(make_tl(spec, fps=rnd.choice([15, 24, 30, 60])))

    def test_tiny_scene_is_dropped_without_gap(self):
        # 場面 b が 1 フレームに満たないとき、片を作らず、隣の片が間を埋める
        tl = make_tl([("a", 1, 2.0, 0.0), ("b", 1, 0.01, 0.0), ("c", 1, 2.0, 0.0)])
        plan = self.check_plan(tl)
        self.assertNotIn("b", [p["scene"] for p in plan])

    def test_single_segment(self):
        plan = self.check_plan(make_tl([("a", 1, 1.0, 0.5)]))
        self.assertEqual(len(plan), 1)


class KeyTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        d = Path(self.tmp.name)
        self.scenes = d / "scenes"
        self.scenes.mkdir()
        for n in ("a", "b", "c"):
            (self.scenes / f"{n}.py").write_text(f"# scene {n}\n", encoding="utf-8")
        (self.scenes / "_common.py").write_text("X = 1\n", encoding="utf-8")
        self.src = d / "src"
        self.src.mkdir()
        for n in pieces.COMMON_SOURCES:
            (self.src / n).write_text(f"# {n}\n", encoding="utf-8")
        self.cfg = {"video": {"fps": 30, "crf": 18}, "colors": {"text": "#000"}, "palette": {"A": "#111"},
                    "layout": {"fig": [0, 0, 1, 1]}, "tts": {"speaker": "x"}, "asr": {"model": "m"},
                    "mobile": {"crf": 30}, "paths": {"build": "build"}}

    def keys(self, tl=None, cfg=None):
        tl = tl or make_tl(SPEC)
        cfg = cfg or self.cfg
        common, conf = pieces.common_hash(self.src), pieces.config_hash(cfg)
        return [pieces.piece_key(pieces.piece_signature(tl, p),
                                 pieces.scene_source_hash(self.scenes, p["scene"]), common, conf)
                for p in pieces.plan_pieces(tl)]

    def test_stable(self):
        self.assertEqual(self.keys(), self.keys())

    def test_text_change_only_that_piece(self):
        tl = make_tl(SPEC)
        tl["segments"][2]["text"] = "変えた文面"      # 場面 b
        base, new = self.keys(), self.keys(tl)
        self.assertEqual([a != b for a, b in zip(base, new)], [False, True, False, False])

    def test_step_change(self):
        tl = make_tl(SPEC)
        tl["segments"][1]["step"] = 3
        self.assertNotEqual(self.keys()[0], self.keys(tl)[0])

    def test_relative_timing_change(self):
        tl = make_tl(SPEC)
        tl["segments"][0]["audio_end"] += 0.5
        self.assertNotEqual(self.keys()[0], self.keys(tl)[0])

    def test_subtitle_change(self):
        tl = make_tl(SPEC)
        tl["segments"][4]["subs"][0]["lines"] = ["別の字幕"]
        base, new = self.keys(), self.keys(tl)
        self.assertEqual([a != b for a, b in zip(base, new)], [False, False, False, True])

    def test_scene_source_change_only_that_scene(self):
        base = self.keys()
        (self.scenes / "b.py").write_text("# scene b\n\n#\n", encoding="utf-8")
        new = self.keys()
        self.assertEqual([a != b for a, b in zip(base, new)], [False, True, False, False])

    def test_scenes_common_part_changes_all(self):
        base = self.keys()
        (self.scenes / "_common.py").write_text("X = 2\n", encoding="utf-8")
        self.assertTrue(all(a != b for a, b in zip(base, self.keys())))

    def test_common_source_changes_all(self):
        base = self.keys()
        (self.src / "canvas.py").write_text("# changed\n", encoding="utf-8")
        self.assertTrue(all(a != b for a, b in zip(base, self.keys())))

    def test_render_config_changes_all(self):
        base = self.keys()
        for table, k, v in [("colors", "text", "#fff"), ("palette", "A", "#222"), ("video", "crf", 20)]:
            cfg = copy.deepcopy(self.cfg)
            cfg[table][k] = v
            self.assertTrue(all(a != b for a, b in zip(base, self.keys(cfg=cfg))), table)

    def test_unrelated_config_does_not_change(self):
        base = self.keys()
        cfg = copy.deepcopy(self.cfg)
        cfg["tts"]["speaker"] = "other"
        cfg["asr"]["model"] = "other"
        cfg["mobile"]["crf"] = 40
        cfg["paths"]["build"] = "elsewhere"
        self.assertEqual(base, self.keys(cfg=cfg))

    def test_other_scene_edit_does_not_change(self):
        # 場面 c の源を変えても a, b は変わらない
        base = self.keys()
        (self.scenes / "c.py").write_text("# scene c\n#\n", encoding="utf-8")
        self.assertEqual(base[:3], self.keys()[:3])

    def test_absolute_shift_by_whole_frames_does_not_change(self):
        # 場面より前が 1 秒 (= 30 フレーム) 長くなっても、後続の片の中身は同じ
        shifted = make_tl([("z", 1, 0.5, 0.5)] + SPEC)
        base, new = self.keys(), self.keys(shifted)
        self.assertEqual(base, new[1:])

    def test_phase_change_changes_key(self):
        # 刻みとの位相が変わると描画が変わるので、キーも変わる
        shifted = make_tl([("z", 1, 0.5, 0.516)] + SPEC)
        self.assertNotEqual(self.keys()[1], self.keys(shifted)[2])


if __name__ == "__main__":
    unittest.main()
