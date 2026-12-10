"""画面の共通部分: 見出し帯、種類の札、字幕帯、章バー、プログレスバー。
章名、札、色、領域はすべて project.toml から読む。"""
import numpy as np

import project
from canvas import Canvas, hex_rgb


def sub_y():
    return tuple(project.get().layout["sub"])


def _slots(c, chapters, size):
    """章名の固定位置。▶の幅を各章名の左に確保して、現在の章によって位置が動かないようにする。"""
    W = project.get().W
    tri_w = c.text_size("▶", size, True)[0] + 8
    arrow_w = c.text_size("→", size)[0]
    gap = 26
    widths = [tri_w + c.text_size(n, size, True)[0] for _, n in chapters]
    total = sum(widths) + (len(widths) - 1) * (arrow_w + 2 * gap)
    x = (W - total) / 2
    slots = []
    for i, w in enumerate(widths):
        slots.append((x, x + tri_w, w))
        x += w
        if i < len(widths) - 1:
            slots.append(("arrow", x + gap))
            x += arrow_w + 2 * gap
    return slots


def _tag(key):
    tags = project.get().tags
    if key not in tags:
        raise KeyError(f"札 {key} が project.toml の [tags] に無い")
    return tags[key]["label"], tags[key]["color"]


def draw_header(c, title, tag):
    P = project.get()
    L = P.layout
    right = P.W - L["margin_x"]
    cy = L["header_h"] / 2
    c.group = "header"
    tag_box = None
    tags = [tag] if isinstance(tag, str) else list(tag or [])
    if len(tags) == 1:
        name, col = _tag(tags[0])
        tag_box = c.badge(right, cy, name, col, size=28, anchor="rm")
    elif tags:
        # 2枚のときは縦に並べる。上の札は1枚のときと同じ位置と大きさのままにし、
        # 段の切り替えのフェードで新旧の札が重ならないようにする
        (n1, c1), (n2, c2) = _tag(tags[0]), _tag(tags[1])
        boxes = [c.badge(right, cy, n1, c1, size=28, anchor="rm"),
                 c.badge(right, cy + 46, n2, c2, size=22, anchor="rm", pad=(12, 4))]
        tag_box = (min(b[0] for b in boxes), 0, right, L["header_h"])
    if title:
        size = L["title_size"]
        max_w = (tag_box[0] - 40 if tag_box else right) - L["margin_x"]
        while c.text_size(title, size, True)[0] > max_w and size > L["title_min_size"]:
            size -= 1
        c.text(L["margin_x"], cy, title, size, True, P.colors["text"], "lm")
    c.group = "fig"


def draw_chapter_bar(c, chapter):
    P = project.get()
    if not P.chapters:
        return
    L, C = P.layout, P.colors
    y0, size = L["bar_y0"], L["chapter_size"]
    c.group = "bar"
    c.rect(0, y0, P.W, y0 + 1, fill=C["bar_line"], check=False)
    cy = y0 + (P.H - y0) / 2
    ci = 0
    for s in _slots(c, P.chapters, size):
        if s[0] == "arrow":
            c.text(s[1], cy, "→", size, False, C["bar_inactive"], "lm")
            continue
        cid, name = P.chapters[ci]
        x_tri, x_name, _ = s
        cur = cid == chapter
        col = C["accent"] if cur else C["bar_inactive"]
        box = c.text(x_name, cy, name, size, True, col, "lm")
        if cur:
            c.text(x_tri, cy, "▶", size, True, C["accent"], "lm")
            c.rect(box[0], box[3] + 4, box[2], box[3] + 8, fill=C["accent"], check=False)
        ci += 1
    c.group = "fig"


def draw_sub_band(c):
    P = project.get()
    y0, y1 = sub_y()
    c.rect(0, y0, P.W, y1, fill=P.colors["sub_bg"], check=False)


_sub_cache = {}


def subtitle_band(lines):
    """字幕帯の画像を numpy で返す。"""
    P = project.get()
    key = (P.root, tuple(lines))
    if key in _sub_cache:
        return _sub_cache[key]
    y0, y1 = sub_y()
    c = Canvas(P.W, y1 - y0, bg=P.colors["sub_bg"])
    size = P.subtitle["size"]
    _, th = c.text_size("あ", size, True)
    step = th + P.subtitle["line_gap"]
    total = step * (len(lines) - 1) + th
    ty = (y1 - y0 - total) / 2
    for i, s in enumerate(lines):
        box = c.text(P.W / 2, ty + i * step, s, size, True, P.colors["text"], "mt")
        assert box[0] >= 0 and box[2] <= P.W and box[1] >= 0 and box[3] <= y1 - y0, ("字幕が帯の外", s)
    arr = np.asarray(c.image(), dtype=np.uint8)
    _sub_cache[key] = arr
    return arr


def draw_progress_track(c, rect, label=None):
    """考える時間などの帯の台。中身は動画の組み立て時に fill_progress で塗る。"""
    P = project.get()
    x0, y0, x1, y1 = rect
    c.text(x0, y0 - 10, label or P.layout["progress_label"], 26, False, P.colors["gray"], "lb")
    c.rect(x0, y0, x1, y1, fill=P.colors["track"], radius=(y1 - y0) / 2, label="progress")


def fill_progress(frame, rect, frac):
    """frame (numpy HxWx3) にプログレスバーの進み具合を塗る。"""
    if frac <= 0:
        return
    x0, y0, x1, y1 = [int(round(v)) for v in rect]
    xe = x0 + int(round((x1 - x0) * min(1.0, frac)))
    if xe <= x0:
        return
    frame[y0:y1, x0:xe] = hex_rgb(project.get().colors["accent"])
