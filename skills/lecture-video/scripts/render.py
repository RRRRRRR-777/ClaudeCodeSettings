"""時刻表からフレームを組み立てる。

静止画 (場面・段階・アニメの値ごと) はキャッシュし、毎フレーム描くのは
フェード、アニメ、字幕帯、プログレスバーだけにする。
"""
import numpy as np

import project
import scenekit
from canvas import Canvas, check_boxes
from layout import draw_header, draw_chapter_bar, draw_sub_band, subtitle_band, fill_progress, sub_y


def spec(scene):
    scenekit.load([scene])
    return scenekit.REGISTRY[scene]


def draw_canvas(scene, step, chapter, params=None):
    sp = spec(scene)
    c = Canvas()
    draw_sub_band(c)
    draw_header(c, sp.title_at(max(step, 1)), sp.tag_at(max(step, 1)))
    draw_chapter_bar(c, chapter)
    if step > 0:
        sp.draw(c, step, **(params or {}))
    return c


_static = {}


def static_frame(scene, step, chapter, params=None):
    key = (scene, step, chapter, tuple(sorted((params or {}).items())))
    if key not in _static:
        if len(_static) > 400:
            _static.clear()
        _static[key] = np.asarray(draw_canvas(scene, step, chapter, params).image(), dtype=np.uint8)
    return _static[key], key


def check(scene, step, chapter=None, params=None):
    c = draw_canvas(scene, step, chapter, params)
    return check_boxes(c.boxes, allow_overlap=spec(scene).allow_overlap)


def anim_params(seg, rel):
    if not seg.get("anim"):
        return {}
    sp = spec(seg["scene"])
    if seg["anim"] not in sp.anims:
        raise KeyError(f"場面 {seg['scene']} にアニメ {seg['anim']} が無い")
    return sp.anims[seg["anim"]](rel)


class FrameMaker:
    """時刻表の区間を順に進めながらフレームを作る。"""

    def __init__(self, tl):
        self.segs = tl["segments"]
        self.fps = tl["fps"]
        self.fade = project.get().fade
        self.i = 0
        self.last_key = None
        self.last = None

    def seg_at(self, t):
        if t < self.segs[self.i]["start"]:
            self.i = 0
        while self.i < len(self.segs) - 1 and t >= self.segs[self.i]["end"]:
            self.i += 1
        return self.i

    def frame(self, t):
        i = self.seg_at(t)
        seg = self.segs[i]
        rel = t - seg["start"]
        params = anim_params(seg, rel)
        cur, ckey = static_frame(seg["scene"], seg["step"], seg["chapter"], params)

        prev = None
        if rel < self.fade:
            p = self.segs[i - 1] if i > 0 else None
            if p is None or p["scene"] != seg["scene"]:
                prev = (seg["scene"], 0, seg["chapter"], {})
            elif p["step"] != seg["step"]:
                prev = (p["scene"], p["step"], p["chapter"], anim_params(p, p["end"] - p["start"]))
        alpha = round(rel / self.fade, 3) if prev else 1.0

        sub_idx = None
        for k, sb in enumerate(seg["subs"]):
            if sb["start"] <= t < sb["end"] or (k == len(seg["subs"]) - 1 and t >= sb["start"]):
                sub_idx = k
                break
        prog = spec(seg["scene"]).progress.get(seg["step"])
        frac = None
        if prog:
            pause = seg["end"] - seg["audio_end"]
            frac = round(min(1.0, max(0.0, (t - seg["audio_end"]) / pause)) if pause > 0 else 0.0, 3)

        key = (ckey, prev, alpha, i, sub_idx, frac)
        if key == self.last_key:
            return self.last
        if prev:
            pimg, _ = static_frame(*prev)
            f = (pimg.astype(np.float32) * (1 - alpha) + cur.astype(np.float32) * alpha + 0.5).astype(np.uint8)
        else:
            f = cur.copy()
        if sub_idx is not None:
            y0, y1 = sub_y()
            f[y0:y1] = subtitle_band(seg["subs"][sub_idx]["lines"])
        if prog and frac:
            fill_progress(f, prog, frac)
        self.last_key, self.last = key, f
        return f
