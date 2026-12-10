"""compare: 二つのクラスの平均の表、人型アイコン、矢印、考える時間の帯。"""
from scenekit import SceneSpec, register
from parts import table
from layout import draw_progress_track
from _common import PAL

BAR = (360, 640, 1560, 668)


def draw(c, step):
    rows = [["", "平均", "標準偏差"], ["1組", "6点", "0.5"], ["2組", "6点", "3.0"]]
    box = table(c, 360, 200, [300, 450, 450], 90, rows, colors={(2, 2): PAL["warn"]}, size=36)
    if step >= 2:
        c.arrow(1650, 380, 1650, 290, color=PAL["warn"], width=6, head=26, label="矢印")
        c.person(1750, 250, 150, PAL["C"], label="人")
    if step >= 3:
        c.text(960, 560, "平均が同じなら、同じクラスと言えるか？", 44, True, "#1A1A1A", "mm", label="問い")
        draw_progress_track(c, BAR)


register(SceneSpec(name="compare", draw=draw, title="二つのクラスを比べる", tag="example",
                   progress={3: BAR}))
