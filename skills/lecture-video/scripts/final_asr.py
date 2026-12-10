"""完成した MP4 の音声トラックを通しで認識し、時刻表の区間ごとに原稿と照合する。必須語も確かめる。

  final_asr.py --project P [--video build/lecture_draft.mp4] [--timeline build/timeline.json]
"""
import argparse
import difflib
import json
import subprocess

import project
import asr_check
from script_parser import load_readings, load_required


def main():
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    ap.add_argument("--video")
    ap.add_argument("--timeline")
    a = ap.parse_args()
    P = project.use(a.project, a.build)
    video = P.root / a.video if a.video else P.build / "lecture_draft.mp4"
    tl = json.loads((P.root / a.timeline if a.timeline else P.build / "timeline.json").read_text(encoding="utf-8"))
    P.check.mkdir(parents=True, exist_ok=True)
    wav = P.check / "final_audio.wav"
    subprocess.run([P.ffmpeg, "-y", "-loglevel", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000",
                    str(wav)], check=True)
    import mlx_whisper
    A = P.asr
    r = mlx_whisper.transcribe(str(wav), path_or_hf_repo=A["model"], language=A["language"],
                               word_timestamps=True, condition_on_previous_text=False)
    words = [w for s in r["segments"] for w in s.get("words", [])]
    (P.check / "final_asr_segments.json").write_text(json.dumps(r["segments"], ensure_ascii=False), encoding="utf-8")
    pairs, dic = load_readings(), load_required()
    rows, tot_ref, tot_match = [], 0, 0
    for s in tl["segments"]:
        hyp = "".join(w["word"] for w in words if s["start"] <= (w["start"] + w["end"]) / 2 < s["end"])
        x, y = asr_check.to_hira(s["reading"], pairs), asr_check.to_hira(hyp, pairs)
        sm = difflib.SequenceMatcher(None, x, y, autojunk=False)
        m = sum(b.size for b in sm.get_matching_blocks())
        ratio = 2 * m / (len(x) + len(y)) if (x or y) else 1
        miss = asr_check.missing_words(s.get("must", []), hyp, dic)
        tot_ref += len(x)
        tot_match += m
        rows.append((ratio, miss, s["id"], f'{s["scene"]} {s["step"]}',
                     f'{int(s["start"] // 60):02d}:{s["start"] % 60:05.2f}', s["text"], hyp))
    thr = A["threshold"]
    bad = sorted(x for x in rows if x[0] < thr or x[1])
    out = ["# 完成MP4の音声トラックの照合", "",
           f"区間数 {len(rows)}、かな正規化後の一致文字の割合 {tot_match / max(tot_ref, 1):.3f}", "",
           "| 一致率 | 不足語 | id | 場面 | 時刻 | 原稿 | 認識 |", "|---|---|---|---|---|---|---|"]
    for ratio, miss, sid, sc, t, text, hyp in bad:
        out.append(f"| {ratio:.2f} | {'・'.join(miss)} | {sid} | {sc} | {t} | {text} | {hyp} |")
    out += ["", f"一致した区間: {len(rows) - len(bad)} / {len(rows)}"]
    rp = P.check / "final_asr_report.md"
    rp.write_text("\n".join(out) + "\n", encoding="utf-8")
    print("\n".join(out[:40]))
    print(f"-> {rp}")


if __name__ == "__main__":
    main()
