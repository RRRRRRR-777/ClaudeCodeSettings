"""scores: 得点の横軸に3人の点を打つ。
y: 150-200 題 / 520 横軸 / 450-510 点のラベル / 620 説明の札"""
from scenekit import SceneSpec, register
from parts import axis, dot_label, card
from _common import PAL

AX_Y = 520
X0, X1 = 260, 1660
SCORES = {"Aさん": (4, PAL["A"]), "Bさん": (6, PAL["B"]), "Cさん": (9, PAL["C"])}


def draw(c, step, shift=0.0):
    if step == 1:
        c.text(960, 460, "テストの得点と平均", 56, True, "#1A1A1A", "mm")
        return
    fx = axis(c, X0, X1, AX_Y, 0, 10, size=28, tick=14, num_gap=16)
    c.text((X0 + X1) / 2, 610, "得点（点）", 30, True, "#1A1A1A", "mt", label="軸名")
    for name, (v, col) in SCORES.items():
        dot_label(c, fx(v + (shift if name == "Aさん" else 0)), AX_Y, col, [name, f"{v}点"], label=name)
    card(c, 560, 660, 1360, 770, "平均", ["（4 + 6 + 9）÷ 3 = 6.3 点"], outline=PAL["A"], label="平均カード")


def _shift(t):
    """区間開始 0.5 秒後から 1.5 秒かけて A さんの点を 1 点分右へ動かす。"""
    u = min(1.0, max(0.0, (t - 0.5) / 1.5))
    return {"shift": round(u * u * (3 - 2 * u), 3)}


register(SceneSpec(name="scores", draw=draw, title="得点を点で示す", tag=["example", "fake"],
                   anims={"shift": _shift}))
