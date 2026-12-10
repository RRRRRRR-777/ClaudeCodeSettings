"""区間の音声と無音を連結して narration.wav を作り、そのサンプル数から時刻表を決める。"""
import json

import numpy as np
import soundfile as sf

import project
from subtitles import timed_chunks


def build(segs, outdir):
    P = project.get()
    SR = P.SR
    outdir.mkdir(parents=True, exist_ok=True)
    parts, entries, pos = [], [], 0
    for s in segs:
        a, sr = sf.read(P.audio / f"{s.id}.wav", dtype="float32")
        assert sr == SR
        n_audio = len(a)
        n_pause = int(round(s.pause * SR))
        parts += [a, np.zeros(n_pause, dtype=np.float32)]
        start, audio_end, end = pos / SR, (pos + n_audio) / SR, (pos + n_audio + n_pause) / SR
        e = s.to_dict()
        e.update(start=start, audio_end=audio_end, end=end,
                 start_sample=pos, audio_samples=n_audio, pause_samples=n_pause)
        e["subs"] = [{"start": a0, "end": a1, "lines": ln} for a0, a1, ln in
                     timed_chunks(s.text, start, audio_end, end)]
        entries.append(e)
        pos += n_audio + n_pause
    wav = np.concatenate(parts) if parts else np.zeros(0, np.float32)
    sf.write(outdir / "narration.wav", wav, SR, subtype="PCM_16")
    total = pos / SR
    tl = {"sample_rate": SR, "fps": P.FPS, "total_samples": pos, "duration": total,
          "frames": int(np.ceil(total * P.FPS)), "segments": entries}
    (outdir / "timeline.json").write_text(json.dumps(tl, ensure_ascii=False, indent=1), encoding="utf-8")
    return tl


def load(outdir):
    return json.loads((outdir / "timeline.json").read_text(encoding="utf-8"))
