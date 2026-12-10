"""音声の取り直し。不一致 (一致率が閾値未満、または必須語が無い) の区間を最大N回合成し直し、最も良い音声を残す。

  retake.py --project P                 全区間を照合し、不一致だけ取り直す
  retake.py --project P s018,s097       指定した区間だけ取り直す
  オプション: --max N (既定は project.toml の [asr] max_retakes)
"""

import project
import tts
import asr_check


def _one(seg, row, max_retakes, pairs, dic, log):
    """1区間を取り直す。最も良い採点値の合成結果を残し、(採点値, 一致したか) を返す。"""
    raw = tts.raw_path(seg)
    best_bytes, best = raw.read_bytes(), row["score"]
    ok = row["ok"]
    for i in range(1, max_retakes + 1):
        if ok:
            break
        tts.redo([seg], {seg.id}, log=lambda *_: None)
        tts.synthesize([seg], log=lambda *_: None)
        wav = project.get().audio / f"{seg.id}.wav"
        hyp = asr_check.transcribe_one(wav)
        ratio, miss, sc, _, _ = asr_check.score(seg.reading, hyp, seg.must, pairs, dic)
        ok = ratio >= project.get().asr["threshold"] and not miss
        log(f"[retake] {seg.id} {i}/{max_retakes} 一致率 {ratio:.2f} 不足語 {miss or '-'} 認識: {hyp}")
        if sc > best:
            best, best_bytes = sc, raw.read_bytes()
    raw.write_bytes(best_bytes)          # 最良の合成結果を戻す
    tts.synthesize([seg], log=lambda *_: None)
    return best, ok


def auto(segs, rows, max_retakes, log=print):
    """rows (asr_check.evaluate の結果) の不一致の区間を取り直す。"""
    from script_parser import load_readings, load_required
    pairs, dic = load_readings(), load_required()
    by_id = {s.id: s for s in segs}
    for r in rows:
        if r["ok"]:
            continue
        best, ok = _one(by_id[r["id"]], r, max_retakes, pairs, dic, log)
        log(f"[retake] {r['id']} 採用 採点値 {best:.2f} {'一致' if ok else 'まだ不一致'}")


if __name__ == "__main__":
    import argparse
    from script_parser import parse
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    ap.add_argument("ids", nargs="?", help="区間 id (カンマ区切り)。省略すると不一致の区間すべて")
    ap.add_argument("--max", type=int)
    a = ap.parse_args()
    P = project.use(a.project, a.build)
    n = a.max if a.max is not None else P.asr["max_retakes"]
    segs = parse()
    tts.synthesize(segs)
    rows = asr_check.evaluate(segs)
    if a.ids:
        want = set(a.ids.split(","))
        for r in rows:
            if r["id"] in want:
                r["ok"] = False      # 指定した区間は一致していても取り直す
    auto(segs, rows, n)
    asr_check.write_report(asr_check.evaluate(segs), P.build / "asr_report.md")
