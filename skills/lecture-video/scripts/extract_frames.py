"""MP4 から指定時刻の静止画を書き出す。

  時刻で:   extract_frames.py --project P VIDEO OUTDIR 12.5 30.0 ...
  区間で:   extract_frames.py --project P VIDEO OUTDIR --timeline TL.json --at graph:8:+0.3 graph:8:end ...
     場面:段階:位置。位置は +秒 (区間開始から)、audio_end-秒、end-秒、mid、start、end。
  全段階:   extract_frames.py --project P VIDEO OUTDIR --timeline TL.json --all-steps
     各 (場面, 段階) の最後の区間の、無音の終わり直前のフレームを書く。
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import project  # noqa: E402


def grab(video, t, out):
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([project.get().ffmpeg, "-y", "-loglevel", "error", "-ss", f"{t:.3f}", "-i", str(video),
                    "-frames:v", "1", str(out)], check=True)


def seg_time(segs, spec):
    scene, step, pos = (spec.split(":") + ["end"])[:3]
    cand = [s for s in segs if s["scene"] == scene and s["step"] == int(step)]
    if not cand:
        raise SystemExit(f"区間が無い: {spec}")
    s = cand[-1] if pos.startswith("end") or pos.startswith("audio_end") else cand[0]
    if pos == "start":
        return s["start"] + 0.02
    if pos == "mid":
        return (s["start"] + s["end"]) / 2
    if pos.startswith("+"):
        return s["start"] + float(pos[1:])
    if pos.startswith("audio_end"):
        return s["audio_end"] - float(pos[len("audio_end"):] or 0)
    if pos.startswith("end"):
        return s["end"] - float(pos[len("end"):] or 0.1)
    raise SystemExit(f"位置の書式が違う: {spec}")


def main():
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    ap.add_argument("video")
    ap.add_argument("outdir")
    ap.add_argument("times", nargs="*", type=float)
    ap.add_argument("--timeline")
    ap.add_argument("--at", nargs="*", default=[])
    ap.add_argument("--all-steps", action="store_true")
    ap.add_argument("--prefix", default="")
    a = ap.parse_args()
    project.use(a.project, a.build)
    out = Path(a.outdir)
    for t in a.times:
        grab(a.video, t, out / f"{a.prefix}t{t:08.2f}.png")
    if a.at or a.all_steps:
        segs = json.loads(Path(a.timeline).read_text(encoding="utf-8"))["segments"]
        for spec in a.at:
            t = seg_time(segs, spec)
            grab(a.video, t, out / f"{a.prefix}{spec.replace(':', '_').replace('+', 'p')}.png")
            print(spec, f"{t:.2f}s")
        if a.all_steps:
            last = {}
            for s in segs:
                last[(s["scene"], s["step"])] = s
            for (scene, step), s in last.items():
                grab(a.video, s["end"] - 0.1, out / scene / f"{scene}_{step:02d}.png")
            print(f"{len(last)} 枚")


if __name__ == "__main__":
    main()
