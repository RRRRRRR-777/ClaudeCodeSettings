"""場面の各段階を静止画で描き、自動検査の結果を出す (音声も時刻表も使わない)。

  preview.py --project P graph humors          -> <build>/preview/<場面>/<場面>_NN.png
  preview.py --project P humors --steps 3,11   段階を絞る
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import project  # noqa: E402
from script_parser import parse  # noqa: E402

ap = argparse.ArgumentParser()
project.add_project_arg(ap)
ap.add_argument("scenes", nargs="+")
ap.add_argument("--steps")
a = ap.parse_args()
P = project.use(a.project, a.build)
import render  # noqa: E402

segs = parse()
n_bad = 0
for scene in a.scenes:
    steps = sorted({s.step for s in segs if s.scene == scene})
    chapter = next(s.chapter for s in segs if s.scene == scene)
    if a.steps:
        steps = [int(x) for x in a.steps.split(",")]
    out = P.build / "preview" / scene
    out.mkdir(parents=True, exist_ok=True)
    for st in steps:
        c = render.draw_canvas(scene, st, chapter)
        c.image().save(out / f"{scene}_{st:02d}.png")
        probs = render.check(scene, st, chapter)
        n_bad += len(probs)
        print(f"{scene} {st}: {'OK' if not probs else ''}")
        for p in probs:
            print("   ", p)
    print(f"-> {out}")
sys.exit(1 if n_bad else 0)
