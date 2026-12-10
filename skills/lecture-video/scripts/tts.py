"""区間ごとの音声合成。読み上げ文と話者設定のハッシュでキャッシュする。

- <build>/audio/raw/<hash>.wav : 合成そのまま (読み上げ文と話者設定のハッシュ)
- <build>/audio/<id>.wav       : 無音を切った区間の音声 (毎回 raw から作り直す。安価)
"""
import hashlib
import json
import sys
import time

import numpy as np
import soundfile as sf

import project


def voice_hash(reading):
    t = project.get().tts
    key = json.dumps([reading, t["model"], t["speaker"], t["language"], t["instruct"]],
                     ensure_ascii=False)
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]


def raw_path(seg):
    return project.get().audio_raw / f"{voice_hash(seg.reading)}.wav"


def trim_silence(a, sr, db, keep):
    if len(a) == 0:
        return a
    win = int(sr * 0.01)
    n = len(a) // win
    if n == 0:
        return a
    frames = a[: n * win].reshape(n, win)
    rms = np.sqrt((frames ** 2).mean(axis=1) + 1e-12)
    thr = rms.max() * (10 ** (db / 20))
    idx = np.nonzero(rms > thr)[0]
    if len(idx) == 0:
        return a
    k = int(sr * keep)
    s = max(0, idx[0] * win - k)
    e = min(len(a), (idx[-1] + 1) * win + k)
    return a[s:e]


def redo(segs, ids, log=print):
    """指定した区間の合成結果を退避して、次の synthesize で作り直させる。"""
    rej = project.get().audio_raw / "rejected"
    rej.mkdir(parents=True, exist_ok=True)
    for s in segs:
        if s.id in ids and raw_path(s).exists():
            n = len(list(rej.glob(raw_path(s).stem + "*")))
            raw_path(s).rename(rej / f"{raw_path(s).stem}_{n}.wav")
            log(f"[tts] 取り直し {s.id} {s.scene}{s.step}")


_model = None


def _load_model():
    global _model
    if _model is None:
        from mlx_audio.tts.utils import load_model
        _model = load_model(project.get().tts["model"])
    return _model


def synthesize(segs, log=print):
    P = project.get()
    t = P.tts
    SR = P.SR
    P.audio_raw.mkdir(parents=True, exist_ok=True)
    todo = [s for s in segs if not raw_path(s).exists()]
    seen, uniq = set(), []     # 同じ読み上げ文は1回だけ合成する
    for s in todo:
        h = voice_hash(s.reading)
        if h not in seen:
            seen.add(h)
            uniq.append(s)
    if uniq:
        log(f"[tts] 合成 {len(uniq)} 区間 (キャッシュ済み {len(segs) - len(todo)})")
        model = _load_model()
        for i, s in enumerate(uniq, 1):
            if raw_path(s).exists():
                continue
            t0 = time.time()
            res = list(model.generate_custom_voice(text=s.reading, speaker=t["speaker"],
                                                   language=t["language"], instruct=t["instruct"]))
            a = np.concatenate([np.array(r.audio, dtype=np.float32) for r in res])
            tmp = raw_path(s).with_suffix(".tmp.wav")
            sf.write(tmp, a, SR)
            tmp.rename(raw_path(s))
            log(f"[tts] {i}/{len(uniq)} {s.id} {s.scene}{s.step} 音声 {len(a)/SR:.1f}s 生成 {time.time()-t0:.1f}s")
            sys.stdout.flush()
    P.audio.mkdir(parents=True, exist_ok=True)
    for s in segs:
        a, sr = sf.read(raw_path(s), dtype="float32")
        assert sr == SR, f"音声の標本化周波数 {sr} が設定 {SR} と違う"
        if a.ndim > 1:
            a = a.mean(axis=1)
        sf.write(P.audio / f"{s.id}.wav", trim_silence(a, SR, t["trim_db"], t["trim_keep"]), SR)


if __name__ == "__main__":
    import argparse
    from script_parser import parse
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    ap.add_argument("--scenes")
    args = ap.parse_args()
    project.use(args.project, args.build)
    segs = parse()
    if args.scenes:
        want = set(args.scenes.split(","))
        segs = [s for s in segs if s.scene in want]
    synthesize(segs)
