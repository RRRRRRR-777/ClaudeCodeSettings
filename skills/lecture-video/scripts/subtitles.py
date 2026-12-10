"""字幕のまとまり分けと時間の割り振り。

規則:
- 文面を文 (。？！) に分け、文を節 (、) に分けて、1行34字以内に詰める。
- 34字を超える節は禁則つきで強制改行する。
- まとまりは2行以内。文の切れ目でまとまりを切る。ただし1行の文どうしは同じまとまりに入れてよい。
- 時間は区間の音声時間だけを文字数比で割り振る。無音の間は最後のまとまりを残す（全区間で統一）。
"""
import project

# 既定の値。実際の値は project.toml の [subtitle] (max_cols, max_lines)
MAX_COLS = 34
MAX_LINES = 2


def _limits():
    try:
        s = project.get().subtitle
        return s["max_cols"], s["max_lines"]
    except RuntimeError:
        return MAX_COLS, MAX_LINES

SENT_END = "。？！?!"
CLAUSE_END = "、，,"
CLOSERS = "」』）)】"
# 行頭に置かない文字
NO_HEAD = "、。，．・ー」』）)】？！?!ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々"
# 行末に置かない文字
NO_TAIL = "「『（(【"


def _split_units(text, enders):
    """enders の直後 (閉じ括弧が続けばその後) で区切る。"""
    out, cur, i = [], "", 0
    while i < len(text):
        cur += text[i]
        if text[i] in enders:
            while i + 1 < len(text) and text[i + 1] in CLOSERS:
                i += 1
                cur += text[i]
            out.append(cur)
            cur = ""
        i += 1
    if cur:
        out.append(cur)
    return out


_kks = None


def _word_bounds(s):
    """pykakasi の分かち書きで語の境目の位置を返す。"""
    global _kks
    if _kks is None:
        import pykakasi
        _kks = pykakasi.kakasi()
    pos, out = 0, set()
    for tok in _kks.convert(s):
        pos += len(tok["orig"])
        out.add(pos)
    return out


def _is_hira(ch):
    return "ぁ" <= ch <= "ゖ"


def _ok_cut(s, p):
    return 0 < p < len(s) and s[p] not in NO_HEAD and s[p - 1] not in NO_TAIL


def sentence_lines(sent, cols=None):
    """1文を行に分ける。行数は最小にし、各行の長さをそろえる。
    切る位置は、目標位置に近い読点の後 > 語の境目 > その他 (禁則は守る) の順に選ぶ。"""
    cols = cols or _limits()[0]
    if len(sent) <= cols:
        return [sent]
    n = -(-len(sent) // cols)
    words = _word_bounds(sent)
    lines, start = [], 0
    for k in range(1, n):
        target = start + (len(sent) - start) / (n - k + 1)
        best, best_score = None, None
        lo = max(start + 1, len(sent) - cols * (n - k))
        hi = min(start + cols, len(sent) - 1)
        for p in range(lo, hi + 1):
            if not _ok_cut(sent, p):
                continue
            pen = 0 if sent[p - 1] in CLAUSE_END else 9 if p in words else 18
            if _is_hira(sent[p]) and not _is_hira(sent[p - 1]) and sent[p - 1] not in CLAUSE_END + SENT_END + CLOSERS:
                pen += 10  # 「四気質|を」のように助詞で行を始めない
            score = abs(p - target) + pen
            if best_score is None or score < best_score:
                best, best_score = p, score
        if best is None:
            best = min(start + cols, len(sent) - 1)
        lines.append(sent[start:best])
        start = best
    lines.append(sent[start:])
    return lines


def chunk_text(text):
    """字幕のまとまりのリスト。各まとまりは行のリスト。"""
    cols, max_lines = _limits()
    chunks = []
    cur = []
    for sent in _split_units(text, SENT_END):
        lines = sentence_lines(sent, cols)
        # 1行の文で、今のまとまりが1行なら同じまとまりに入れる
        if len(lines) == 1 and len(cur) == 1 and len(cur[0]) <= cols:
            cur.append(lines[0])
            chunks.append(cur)
            cur = []
            continue
        if cur:
            chunks.append(cur)
            cur = []
        for j in range(0, len(lines), max_lines):
            part = lines[j:j + max_lines]
            if len(part) == max_lines:
                chunks.append(part)
            else:
                cur = part
    if cur:
        chunks.append(cur)
    # 2行目が極端に短いときは、1行目と均す
    out = []
    for c in chunks:
        if len(c) == 2 and len(c[1]) <= 4 and len(c[0]) + len(c[1]) <= cols:
            c = [c[0] + c[1]]
        out.append(c)
    return out


def _weight(lines):
    return max(1, sum(1 for ch in "".join(lines) if ch not in "、。，．「」『』（）？！ "))


def timed_chunks(text, start, audio_end, end):
    """[(開始秒, 終了秒, 行のリスト)]。最後のまとまりは無音の終わりまで残す。"""
    chunks = chunk_text(text)
    total = sum(_weight(c) for c in chunks)
    dur = audio_end - start
    out, t = [], start
    for i, c in enumerate(chunks):
        t2 = t + dur * _weight(c) / total
        if i == len(chunks) - 1:
            t2 = end
        out.append((t, t2, c))
        t = t2
    return out


if __name__ == "__main__":
    import argparse
    from script_parser import parse
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    _a = ap.parse_args()
    project.use(_a.project, _a.build)
    cols, max_lines = _limits()
    for s in parse():
        for c in chunk_text(s.text):
            assert len(c) <= max_lines and all(len(l) <= cols for l in c), (s.id, c)
            print(s.id, " / ".join(c))
