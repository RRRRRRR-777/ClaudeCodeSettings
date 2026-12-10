"""場面から使う汎用の描画部品。題材に依存する値は引数で受け取る。

  axis        横軸と目盛り (値 -> x の関数を返す)
  dot_label   点とラベル
  arrow は Canvas.arrow、人型は Canvas.person、札は Canvas.badge
  card        見出し付きの枠 (カード)
  table       罫線つきの表
  bullets     丸印つきの箇条書き
  speech_bubble 吹き出し
  progress    プログレスバーの台 (layout.draw_progress_track)。場面側は SceneSpec.progress に矩形を渡す
"""
import project
from canvas import TEXT, GRAY
from layout import draw_progress_track as progress  # noqa: F401


def axis(c, x0, x1, y, lo, hi, step=1, size=28, tick=12, color=TEXT, width=3, numbers=True,
         num_gap=8, fmt=str):
    """横軸と目盛り。値 -> x の関数を返す。"""
    c.line([(x0, y), (x1, y)], color, width, label="axis")
    fx = lambda v: x0 + (v - lo) * (x1 - x0) / (hi - lo)
    v = lo
    while v <= hi + 1e-9:
        x = fx(v)
        c.line([(x, y - tick / 2), (x, y + tick / 2)], color, 2, check=False)
        if numbers:
            c.text(x, y + tick / 2 + num_gap, fmt(v), size, False, color, "mt", label=f"tick{v}")
        v += step
    return fx


def dot_label(c, x, y, color, lines=(), r=18, size=30, side="above", gap=10, label="dot"):
    """点 (中心 x, y) とラベル。side は above か below。"""
    c.circle(x, y, r, fill=color, label=label)
    if not lines:
        return
    if side == "above":
        c.lines(x, y - r - gap, list(lines), size, True, color, "mb", gap=0.1, label=f"{label}:ラベル")
    else:
        c.lines(x, y + r + gap, list(lines), size, True, color, "mt", gap=0.1, label=f"{label}:ラベル")


def card(c, x0, y0, x1, y1, title, lines=(), outline=None, fill="#FFFFFF", title_size=32,
         size=28, color=TEXT, label="card"):
    """見出し付きのカード。lines は本文の行。"""
    outline = outline or project.get().colors["accent"]
    c.rect(x0, y0, x1, y1, fill=fill, outline=outline, width=3, radius=16, label=label)
    c.text(x0 + 24, y0 + 20, title, title_size, True, outline, "lt", label=f"{label}:見出し")
    _, th = c.text_size(title, title_size, True)
    if lines:
        c.lines(x0 + 24, y0 + 20 + th + 14, list(lines), size, False, color, "lt", gap=0.35,
                label=f"{label}:本文")


def table(c, x0, y0, col_w, row_h, rows, head_color=None, size=30, grid="#BBBBBB",
          colors=None, label="表"):
    """表。rows は行の文字列のリスト。colors は {(行, 列): 色}。先頭の行は見出し (太字)。
    外接矩形を返す。"""
    colors = colors or {}
    head_color = head_color or project.get().colors["text"]
    xs = [x0]
    for w in col_w:
        xs.append(xs[-1] + w)
    ys = [y0 + i * row_h for i in range(len(rows) + 1)]
    for y in ys:
        c.line([(xs[0], y), (xs[-1], y)], grid, 2, check=False)
    for x in xs:
        c.line([(x, ys[0]), (x, ys[-1])], grid, 2, check=False)
    for r, row in enumerate(rows):
        for k, s in enumerate(row):
            if s == "":
                continue
            col = colors.get((r, k), head_color if r == 0 else TEXT)
            c.text((xs[k] + xs[k + 1]) / 2, (ys[r] + ys[r + 1]) / 2, s, size, r == 0 or k == 0, col, "mm",
                   label=f"{label}{r}.{k}")
    return (xs[0], ys[0], xs[-1], ys[-1])


def bullets(c, items, x=150, y0=250, pitch=170, size=48, wrap_w=1560, color=TEXT, dot=None):
    """丸印つきの箇条書き。長い項目は wrap_w で折り返す。"""
    dot = dot or project.get().colors["accent"]
    for i, s in enumerate(items):
        y = y0 + i * pitch
        c.circle(x, y + 5, 14, fill=dot, check=False)
        c.lines(x + 50, y + 5, c.wrap(s, size, wrap_w, True), size, True, color, "lm", label=f"要点{i}")


def speech_bubble(c, x0, y0, x1, y1, text="……", tail=None, size=30, color=GRAY, label="bubble"):
    """角丸の吹き出し。tail は尾の先端 (x, y)。"""
    if tail:
        tx, ty = tail
        mx = min(max(tx, x0 + 30), x1 - 30)
        c.polygon([(mx - 14, y1 - 2), (mx + 14, y1 - 2), (tx, ty)], fill="#FFFFFF", outline=color,
                  width=2, check=False)
    c.rect(x0, y0, x1, y1, fill="#FFFFFF", outline=color, width=2, radius=(y1 - y0) / 3, label=label)
    if tail:
        mx = min(max(tail[0], x0 + 30), x1 - 30)
        c.rect(mx - 12, y1 - 3, mx + 12, y1 + 1, fill="#FFFFFF", check=False)
    if text:
        c.text((x0 + x1) / 2, (y0 + y1) / 2, text, size, True, color, "mm", label=f"{label}:{text}")
