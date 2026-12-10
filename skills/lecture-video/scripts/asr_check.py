"""区間ごとの音声を whisper で認識し、読み上げ文と比べる。

一致の判定は2つ。どちらかに外れた区間は「不一致」とし、build.py --asr で自動の取り直しにかける。
  1. 一致率: 読み上げ文と認識結果を読み (ひらがな) に直して difflib で比べた値が threshold 以上。
  2. 必須語: 区間の must= と required.tsv の語が、認識結果の表記にそのまま現れる。
     表記で比べるのは、読みで比べると「シュタイナー」が「主体な」と認識されても一致になるため。

読みへの正規化: readings.tsv の置換、数字と A/B/C の読み、pykakasi でひらがなへ、かな以外を落とす。
長音記号「ー」は直前のかなの母音に開く (しゅたいなー -> しゅたいなあ)。落とさない。
"""
import difflib
import hashlib
import json
import re
import statistics
import unicodedata

import soundfile as sf

import project
from script_parser import load_readings, apply_readings

DIG = ["ぜろ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"]
LATIN = {"A": "えー", "B": "びー", "C": "しー", "Ａ": "えー", "Ｂ": "びー", "Ｃ": "しー"}

_ROWS = {"あ": "ぁあかがさざただなはばぱまやゃらわゎ", "い": "ぃいきぎしじちぢにひびぴみり",
         "う": "ぅうくぐすずつづぬふぶぷむゆゅるゔ", "え": "ぇえけげせぜてでねへべぺめれ",
         "お": "ぉおこごそぞとどのほぼぽもよょろを"}
VOWEL = {ch: v for v, chars in _ROWS.items() for ch in chars}


def num_kana(n):
    if n == 0:
        return "ぜろ"
    out = ""
    for unit, name, special in ((1000, "せん", {1: "せん", 3: "さんぜん", 8: "はっせん"}),
                                (100, "ひゃく", {1: "ひゃく", 3: "さんびゃく", 6: "ろっぴゃく", 8: "はっぴゃく"}),
                                (10, "じゅう", {1: "じゅう"})):
        q, n = divmod(n, unit)
        if q:
            out += special.get(q, DIG[q] + name)
    if n:
        out += DIG[n]
    return out


def numbers_to_kana(s):
    def rep(m):
        txt = m.group(0).translate(str.maketrans("０１２３４５６７８９．", "0123456789."))
        if "." in txt:
            a, b = txt.split(".", 1)
            return num_kana(int(a)) + "てん" + "".join(DIG[int(d)] for d in b)
        return num_kana(int(txt)) if len(txt) <= 4 else "".join(DIG[int(d)] for d in txt)
    return re.sub(r"[0-9０-９]+(?:[.．][0-9０-９]+)?", rep, s)


def expand_long(h):
    """「ー」を直前のかなの母音に開く。母音が決まらない位置の「ー」は落とす。"""
    out = []
    for ch in h:
        if ch == "ー":
            v = VOWEL.get(out[-1]) if out else None
            if v:
                out.append(v)
        else:
            out.append(ch)
    return "".join(out)


_kks = None


def to_hira(s, pairs):
    global _kks
    if _kks is None:
        import pykakasi
        _kks = pykakasi.kakasi()
    s = apply_readings(s, pairs)
    for k, v in LATIN.items():
        s = s.replace(k, v)
    for d, k in (("1つ", "ひとつ"), ("2つ", "ふたつ"), ("3つ", "みっつ"), ("4つ", "よっつ"), ("5つ", "いつつ"),
                 ("１つ", "ひとつ"), ("２つ", "ふたつ"), ("３つ", "みっつ")):
        s = s.replace(d, k)
    s = numbers_to_kana(s)
    h = "".join(x["hira"] for x in _kks.convert(s))
    h = re.sub(r"[^ぁ-ゖー]", "", h)
    h = expand_long(h)
    for a, b in (("じゅっ", "じっ"), ("ぢ", "じ"), ("づ", "ず")):   # 表記揺れを同一視する
        h = h.replace(a, b)
    return h


def surface(s):
    """必須語の照合用の表記。NFKC、カタカナをひらがなへ、空白と句読点を落とす。
    漢字は読みに直さない (読みに直すと別の語が同じ読みになって一致してしまう)。「ー」は残す。"""
    s = unicodedata.normalize("NFKC", s)
    s = "".join(chr(ord(ch) - 0x60) if "ァ" <= ch <= "ヶ" else ch for ch in s)
    return re.sub(r"[\s、。，．,.!?！？「」『』（）()・…]", "", s)


def missing_words(words, hyp, dictionary=None):
    """認識結果 hyp に現れない必須語のリスト。dictionary の別表記があればどれか1つで可。"""
    dictionary = dictionary or {}
    h = surface(hyp)
    out = []
    for w in words:
        forms = [w] + list(dictionary.get(w, []))
        if not any(surface(f) in h for f in forms):
            out.append(w)
    return out


def score(ref_reading, hyp_text, must, pairs, dictionary=None):
    """(一致率, 不足語, 採点値)。採点値は取り直しで良し悪しを比べる値で、不足語があれば 0.5 を超えない。"""
    a, b = to_hira(ref_reading, pairs), to_hira(hyp_text, pairs)
    ratio = difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()
    miss = missing_words(must, hyp_text, dictionary)
    return ratio, miss, (min(ratio, 0.5) if miss else ratio), a, b


def _cache_file(wav):
    P = project.get()
    h = hashlib.sha1(wav.read_bytes() + P.asr["model"].encode()).hexdigest()[:16]
    return P.asr_cache / f"{h}.json"


def transcribe_one(wav):
    """1つの WAV を認識する (音声の中身でキャッシュ。取り直した区間は認識し直す)。"""
    p = _cache_file(wav)
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))["text"]
    import mlx_whisper
    A = project.get().asr
    r = mlx_whisper.transcribe(str(wav), path_or_hf_repo=A["model"], language=A["language"],
                               condition_on_previous_text=False)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"text": r["text"]}, ensure_ascii=False), encoding="utf-8")
    return r["text"]


def evaluate(segs, log=print):
    """区間ごとの照合結果の行 (dict) のリスト。"""
    P = project.get()
    from script_parser import load_required
    pairs, dic = load_readings(), load_required()
    thr = P.asr["threshold"]
    rows = []
    for i, s in enumerate(segs, 1):
        wav = P.audio / f"{s.id}.wav"
        hyp = transcribe_one(wav)
        ratio, miss, sc, a, b = score(s.reading, hyp, s.must, pairs, dic)
        dur = sf.info(str(wav)).duration
        rows.append(dict(id=s.id, scene=f"{s.scene} {s.step}", ratio=ratio, missing=miss, score=sc,
                         ok=ratio >= thr and not miss, dur=dur, cps=len(a) / dur if dur else 0,
                         ref=s.reading, hyp=hyp, ref_h=a, hyp_h=b))
        if i % 20 == 0:
            log(f"[asr] {i}/{len(segs)}")
    return rows


def write_report(rows, path, log=print):
    thr = project.get().asr["threshold"]
    cps = [r["cps"] for r in rows]
    med = statistics.median(cps)
    mad = statistics.median(abs(x - med) for x in cps) * 1.4826 or 0.1
    for r in rows:
        r["z"] = (r["cps"] - med) / mad
    bad = sorted([r for r in rows if not r["ok"]], key=lambda r: r["score"])
    odd = sorted([r for r in rows if abs(r["z"]) > 3], key=lambda r: -abs(r["z"]))
    L = ["# 音声認識の照合", "",
         f"区間 {len(rows)}。一致率は読み上げ文と認識結果をひらがなに正規化して比べた値 (difflib の ratio)。",
         f"不一致の条件: 一致率が {thr:.2f} 未満、または必須語が認識結果に無い。",
         f"1秒あたりのかな数: 中央値 {med:.2f}、ばらつき (MAD×1.48) {mad:.2f}。外れ値は中央値から3以上離れた区間。", "",
         f"## 不一致 ({len(bad)} 区間)", "",
         "| id | 場面 | 一致率 | 不足語 | 秒 | 読み上げ文 | 認識結果 |", "|---|---|---|---|---|---|---|"]
    for r in bad:
        L.append(f"| {r['id']} | {r['scene']} | {r['ratio']:.2f} | {'・'.join(r['missing'])} | {r['dur']:.1f} "
                 f"| {r['ref']} | {r['hyp']} |")
    L += ["", f"## 1秒あたりのかな数の外れ値 ({len(odd)} 区間)", "",
          "| id | 場面 | かな/秒 | 偏り | 秒 | 読み上げ文 |", "|---|---|---|---|---|---|"]
    for r in odd:
        L.append(f"| {r['id']} | {r['scene']} | {r['cps']:.2f} | {r['z']:+.1f} | {r['dur']:.1f} | {r['ref']} |")
    L += ["", "## 全区間", "", "| id | 場面 | 一致率 | かな/秒 | 秒 | 認識結果 |", "|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['id']} | {r['scene']} | {r['ratio']:.2f} | {r['cps']:.2f} | {r['dur']:.1f} | {r['hyp']} |")
    L += ["", "## 正規化後の差分 (不一致)", ""]
    for r in bad:
        L += [f"### {r['id']} {r['scene']}", "```", "読み: " + r["ref_h"], "認識: " + r["hyp_h"], "```", ""]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(L) + "\n", encoding="utf-8")
    log(f"[asr] {path} 不一致 {len(bad)} / 外れ値 {len(odd)}")
    return bad


def run(segs, report_path=None, retakes=None, log=print):
    """照合し、不一致の区間を最大 retakes 回まで自動で取り直し、最終の結果を報告する。"""
    P = project.get()
    report_path = report_path or P.build / "asr_report.md"
    n = P.asr["max_retakes"] if retakes is None else retakes
    rows = evaluate(segs, log)
    if n > 0 and any(not r["ok"] for r in rows):
        import retake
        retake.auto(segs, rows, n, log)
        rows = evaluate(segs, log)
    write_report(rows, report_path, log)
    return rows


if __name__ == "__main__":
    import argparse
    from script_parser import parse
    ap = argparse.ArgumentParser(description="区間の音声を認識して照合する (取り直しはしない。取り直しは retake.py)")
    project.add_project_arg(ap)
    ap.add_argument("--scenes")
    a = ap.parse_args()
    P = project.use(a.project, a.build)
    segs = parse()
    scenes = a.scenes.split(",") if a.scenes else None
    if scenes:
        segs = [s for s in segs if s.scene in scenes]
    run(segs, P.out_dir(scenes) / "asr_report.md", retakes=0)
