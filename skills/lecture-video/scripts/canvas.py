"""Pillow の描画をまとめた画布。

- 座標はすべて 1920x1080 の値で渡す。内部では SS 倍で描いて縮小し、図形の縁をなめらかにする。
- 文字と図形の外接矩形を記録し、図の領域外への描画と文字どうしの重なりを検査できる。
"""
import math
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

import project

SS = 2

# 場面で使う既定の色。題材の色は project.toml の [colors] と [palette] で決める
TEXT = "#1A1A1A"
GRAY = "#555555"
ACCENT = "#1F3A93"


@lru_cache(maxsize=None)
def font(size, bold=False):
    reg, bld = project.get().fonts
    return ImageFont.truetype(bld if bold else reg, int(round(size * SS)))


def hex_rgb(c):
    if isinstance(c, tuple):
        return c
    c = c.lstrip("#")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def mix(c1, c2, t):
    """c1 と c2 を t (0..1, 1 で c2) で混ぜた色。"""
    a, b = hex_rgb(c1), hex_rgb(c2)
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


class Canvas:
    def __init__(self, w=None, h=None, bg=None):
        P = project.get()
        w, h = w or P.W, h or P.H
        bg = bg or P.colors["bg"]
        self.w, self.h = w, h
        self.img = Image.new("RGB", (w * SS, h * SS), hex_rgb(bg))
        self.d = ImageDraw.Draw(self.img)
        self.boxes = []   # (kind, label, (x0, y0, x1, y1), group)
        self.group = "fig"

    # ---- 記録 ----
    def _rec(self, kind, label, box):
        self.boxes.append((kind, label, tuple(round(v, 1) for v in box), self.group))

    @staticmethod
    def _s(v):
        return v * SS

    # ---- 文字 ----
    def text_size(self, s, size, bold=False):
        f = font(size, bold)
        x0, y0, x1, y1 = f.getbbox(s, anchor="ls")
        asc, desc = f.getmetrics()
        return (x1 - x0) / SS, (asc + desc) / SS

    def text(self, x, y, s, size, bold=False, color=TEXT, anchor="lt", label=None, check=True):
        """anchor の1文字目は l/m/r、2文字目は t/m/b。行の高さはフォントの ascent+descent。"""
        f = font(size, bold)
        tw, th = self.text_size(s, size, bold)
        ax, ay = anchor[0], anchor[1]
        x0 = x - (tw / 2 if ax == "m" else tw if ax == "r" else 0)
        y0 = y - (th / 2 if ay == "m" else th if ay == "b" else 0)
        if isinstance(color, str):
            color = {k.upper(): v for k, v in project.get().text_safe.items()}.get(color.upper(), color)
        self.d.text((x0 * SS, y0 * SS), s, font=f, fill=hex_rgb(color), anchor="la")
        box = (x0, y0, x0 + tw, y0 + th)
        if check:
            self._rec("text", label or s, box)
        return box

    def lines(self, x, y, lines, size, bold=False, color=TEXT, anchor="lt", gap=0.35, label=None):
        """複数行。anchor の横は各行に、縦は全体に当てる。"""
        _, th = self.text_size("あ", size, bold)
        step = th + size * gap
        total = step * (len(lines) - 1) + th
        ay = anchor[1]
        y0 = y - (total / 2 if ay == "m" else total if ay == "b" else 0)
        boxes = []
        for i, s in enumerate(lines):
            boxes.append(self.text(x, y0 + i * step, s, size, bold, color, anchor[0] + "t", label=label))
        return (min(b[0] for b in boxes), boxes[0][1], max(b[2] for b in boxes), boxes[-1][3])

    def wrap(self, s, size, max_w, bold=False):
        """幅 max_w に収まるよう禁則つきで折り返す。"""
        from subtitles import NO_HEAD
        out, cur = [], ""
        for ch in s:
            if self.text_size(cur + ch, size, bold)[0] > max_w and cur:
                if ch in NO_HEAD and len(cur) > 1:
                    out.append(cur[:-1])
                    cur = cur[-1] + ch
                else:
                    out.append(cur)
                    cur = ch
            else:
                cur += ch
        if cur:
            out.append(cur)
        return out

    # ---- 図形 ----
    def rect(self, x0, y0, x1, y1, fill=None, outline=None, width=2, radius=0, label="rect", check=True):
        S = self._s
        kw = dict(fill=hex_rgb(fill) if fill else None,
                  outline=hex_rgb(outline) if outline else None, width=int(round(width * SS)))
        if radius:
            self.d.rounded_rectangle((S(x0), S(y0), S(x1), S(y1)), radius=S(radius), **kw)
        else:
            self.d.rectangle((S(x0), S(y0), S(x1), S(y1)), **kw)
        if check:
            self._rec("shape", label, (x0, y0, x1, y1))
        return (x0, y0, x1, y1)

    def circle(self, cx, cy, r, fill=None, outline=None, width=2, label="circle", check=True):
        return self.ellipse(cx - r, cy - r, cx + r, cy + r, fill, outline, width, label, check)

    def ellipse(self, x0, y0, x1, y1, fill=None, outline=None, width=2, label="ellipse", check=True):
        S = self._s
        self.d.ellipse((S(x0), S(y0), S(x1), S(y1)), fill=hex_rgb(fill) if fill else None,
                       outline=hex_rgb(outline) if outline else None, width=int(round(width * SS)))
        if check:
            self._rec("shape", label, (x0, y0, x1, y1))
        return (x0, y0, x1, y1)

    def polygon(self, pts, fill=None, outline=None, width=2, label="polygon", check=True):
        self.d.polygon([(x * SS, y * SS) for x, y in pts], fill=hex_rgb(fill) if fill else None,
                       outline=hex_rgb(outline) if outline else None, width=int(round(width * SS)))
        if check:
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            self._rec("shape", label, (min(xs), min(ys), max(xs), max(ys)))

    def line(self, pts, color=TEXT, width=3, label="line", check=True):
        self.d.line([(x * SS, y * SS) for x, y in pts], fill=hex_rgb(color), width=int(round(width * SS)))
        r = width / 2
        for x, y in (pts[0], pts[-1]):
            self.d.ellipse(((x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS), fill=hex_rgb(color))
        if check:
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            self._rec("shape", label, (min(xs) - r, min(ys) - r, max(xs) + r, max(ys) + r))

    def dashed(self, x0, y0, x1, y1, color=TEXT, width=3, dash=14, gap=10, label="dashed", check=True):
        L = math.hypot(x1 - x0, y1 - y0)
        if L == 0:
            return
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        t = 0.0
        while t < L:
            t2 = min(L, t + dash)
            self.d.line(((x0 + ux * t) * SS, (y0 + uy * t) * SS, (x0 + ux * t2) * SS, (y0 + uy * t2) * SS),
                        fill=hex_rgb(color), width=int(round(width * SS)))
            t += dash + gap
        if check:
            self._rec("shape", label, (min(x0, x1) - width / 2, min(y0, y1), max(x0, x1) + width / 2, max(y0, y1)))

    def arrow(self, x0, y0, x1, y1, color=TEXT, width=4, head=18, both=False, label="arrow", check=True):
        L = math.hypot(x1 - x0, y1 - y0)
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        hx, hy = x1 - ux * head * 0.8, y1 - uy * head * 0.8
        sx, sy = (x0 + ux * head * 0.8, y0 + uy * head * 0.8) if both else (x0, y0)
        self.line([(sx, sy), (hx, hy)], color, width, check=False)

        def tip(tx, ty, dx, dy):
            px, py = -dy, dx
            self.polygon([(tx, ty), (tx - dx * head + px * head * 0.55, ty - dy * head + py * head * 0.55),
                          (tx - dx * head - px * head * 0.55, ty - dy * head - py * head * 0.55)],
                         fill=color, check=False)
        tip(x1, y1, ux, uy)
        if both:
            tip(x0, y0, -ux, -uy)
        if check:
            h = head * 0.6
            self._rec("shape", label, (min(x0, x1) - h, min(y0, y1) - h, max(x0, x1) + h, max(y0, y1) + h))

    def badge(self, x, y, s, color, size=28, anchor="rt", fill="#FFFFFF", bold=True, pad=(18, 8), label=None):
        """角丸の枠付きの札。"""
        tw, th = self.text_size(s, size, bold)
        bw, bh = tw + pad[0] * 2, th + pad[1] * 2
        ax, ay = anchor[0], anchor[1]
        x0 = x - (bw / 2 if ax == "m" else bw if ax == "r" else 0)
        y0 = y - (bh / 2 if ay == "m" else bh if ay == "b" else 0)
        self.rect(x0, y0, x0 + bw, y0 + bh, fill=fill, outline=color, width=3, radius=bh / 4, check=False)
        self.text(x0 + pad[0], y0 + pad[1], s, size, bold, color, "lt", check=False)
        self._rec("text", label or s, (x0, y0, x0 + bw, y0 + bh))
        return (x0, y0, x0 + bw, y0 + bh)

    def person(self, cx, top, h, color, label="person"):  # 人型アイコン
        """簡単な人型アイコン。top は頭の上端、h は全高。"""
        r = h * 0.17
        self.circle(cx, top + r, r, fill=color, check=False)
        bw = h * 0.62
        by = top + 2 * r + h * 0.05
        self.rect(cx - bw / 2, by, cx + bw / 2, top + h, fill=color, radius=bw * 0.35, check=False)
        self.rect(cx - bw / 2, top + h - bw * 0.36, cx + bw / 2, top + h, fill=color, check=False)
        self._rec("shape", label, (cx - bw / 2, top, cx + bw / 2, top + h))
        return (cx - bw / 2, top, cx + bw / 2, top + h)

    # ---- 出力 ----
    def image(self):
        return self.img.resize((self.w, self.h), Image.LANCZOS)


def check_boxes(boxes, region=None, allow_overlap=()):
    """図の領域外の描画と、文字どうしの重なりを返す。allow_overlap は許すラベルの組。"""
    problems = []
    region = region or project.get().fig
    rx0, ry0, rx1, ry1 = region
    figs = [b for b in boxes if b[3] == "fig"]
    for kind, label, (x0, y0, x1, y1), _ in figs:
        if x0 < rx0 - 0.5 or y0 < ry0 - 0.5 or x1 > rx1 + 0.5 or y1 > ry1 + 0.5:
            problems.append(f"領域外: {label} {(x0, y0, x1, y1)}")
    texts = [b for b in figs if b[0] == "text"]
    allow = {frozenset(p) for p in allow_overlap}
    for i in range(len(texts)):
        for j in range(i + 1, len(texts)):
            a, b = texts[i], texts[j]
            (ax0, ay0, ax1, ay1), (bx0, by0, bx1, by1) = a[2], b[2]
            if ax0 < bx1 and bx0 < ax1 and ay0 < by1 and by0 < ay1:
                if frozenset((a[1], b[1])) in allow:
                    continue
                problems.append(f"重なり: {a[1]} / {b[1]}")
    return problems
