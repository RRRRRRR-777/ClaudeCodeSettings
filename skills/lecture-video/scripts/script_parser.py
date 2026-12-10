"""原稿 script.txt、読み替え辞書 readings.tsv、必須語辞書 required.tsv の解析。

原稿の書式:
  == chapter <章id>
  -- <場面> <段階> [pause=秒] [anim=名前] [must=語1|語2]
  字幕の文面 (1行)
"""
import re
from dataclasses import dataclass, asdict, field

import project

HEAD_RE = re.compile(r"^--\s+(\S+)\s+(\d+)((?:\s+\S+=\S+)*)\s*$")


@dataclass
class Segment:
    id: str
    chapter: str
    scene: str
    step: int
    pause: float
    anim: str | None
    text: str      # 字幕の文面
    reading: str   # 読み上げ文
    must: list = field(default_factory=list)   # 音声認識の結果に必ず含まれるべき語

    def to_dict(self):
        return asdict(self)


def _rows(path):
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            yield line.split("\t")


def load_readings(path=None):
    path = path or project.get().readings
    pairs = []
    for cols in _rows(path) or []:
        if len(cols) < 2:
            raise ValueError(f"{path.name} の行がタブ区切りでない: {cols!r}")
        pairs.append((cols[0], cols[1]))
    return pairs


def load_required(path=None):
    """必須語の辞書。{語: [許す表記, ...]}。2列目はカンマ区切りの別表記 (任意)。"""
    path = path or project.get().required
    out = {}
    for cols in _rows(path) or []:
        alts = [a for a in (cols[1].split(",") if len(cols) > 1 else []) if a]
        out[cols[0]] = alts
    return out


def apply_readings(text, pairs):
    for src, dst in pairs:
        text = text.replace(src, dst)
    return text


def required_for(text, must, dictionary):
    """区間の必須語。区間の指定と、字幕の文面に現れる辞書の語の和。"""
    words = list(must)
    for w in dictionary:
        if w in text and w not in words:
            words.append(w)
    return words


def parse(path=None, readings_path=None):
    P = project.get()
    path = path or P.script
    pairs = load_readings(readings_path)
    dictionary = load_required()
    chapter_ids = {c for c, _ in P.chapters}
    default_pause = P.tts["default_pause"]
    segs, chapter, pending = [], None, None
    for no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if pending is not None:
            if not line or line.startswith("#"):
                continue
            if line.startswith("--") or line.startswith("=="):
                raise ValueError(f"{no}行目: 区間見出しの次に字幕の文面がない")
            scene, step, opts = pending
            must = [w for w in opts.get("must", "").split("|") if w]
            segs.append(Segment(f"s{len(segs) + 1:03d}", chapter, scene, step,
                                float(opts.get("pause", default_pause)), opts.get("anim"), line,
                                apply_readings(line, pairs), required_for(line, must, dictionary)))
            pending = None
            continue
        if not line or line.startswith("#"):
            continue
        if line.startswith("=="):
            m = re.match(r"^==\s*chapter\s+(\S+)", line)
            if not m:
                raise ValueError(f"{no}行目: 章見出しの書式が違う: {line}")
            chapter = m.group(1)
            if chapter_ids and chapter not in chapter_ids:
                raise ValueError(f"{no}行目: 章 {chapter} が project.toml の [[chapters]] に無い")
            continue
        m = HEAD_RE.match(line)
        if not m:
            raise ValueError(f"{no}行目: 区間見出しの書式が違う: {line}")
        if chapter is None:
            raise ValueError(f"{no}行目: 章より前に区間がある")
        pending = (m.group(1), int(m.group(2)), dict(kv.split("=", 1) for kv in m.group(3).split()))
    if pending is not None:
        raise ValueError("最後の区間に字幕の文面がない")
    return segs


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    project.add_project_arg(ap)
    _a = ap.parse_args()
    project.use(_a.project, _a.build)
    for s in parse():
        print(s.id, s.chapter, s.scene, s.step, s.pause, s.anim or "", s.text, "|", s.reading, "|", s.must)
