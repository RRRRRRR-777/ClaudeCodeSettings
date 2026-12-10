"""場面の登録と読み込み。

場面は <project>/scenes/<name>.py。モジュールの中で register(SceneSpec(...)) を呼ぶ。
1つのモジュールから複数の名前を登録してもよい。_ で始まるファイルは共通部品で、場面として読まない。
"""
import importlib.util
import sys
from dataclasses import dataclass, field
from typing import Callable

import project


@dataclass
class SceneSpec:
    name: str
    draw: Callable                # draw(c, step, **params): step までの要素をすべて描く
    title: object = None          # 見出し。文字列か step -> 文字列
    tag: object = None            # project.toml の [tags] のキー。文字列、キーのリスト、step -> それら
    progress: dict = field(default_factory=dict)   # step -> プログレスバーの矩形 (x0, y0, x1, y1)
    anims: dict = field(default_factory=dict)      # anim 名 -> (区間内の秒 -> params)
    allow_overlap: tuple = ()     # 重なりを許す文字ラベルの組

    def title_at(self, step):
        return self.title(step) if callable(self.title) else self.title

    def tag_at(self, step):
        return self.tag(step) if callable(self.tag) else self.tag


REGISTRY = {}


def register(spec):
    REGISTRY[spec.name] = spec
    return spec


def _import_file(path, modname):
    s = importlib.util.spec_from_file_location(modname, path)
    m = importlib.util.module_from_spec(s)
    sys.modules[modname] = m
    s.loader.exec_module(m)
    return m


def load(names):
    """名前の場面を読み込み、REGISTRY を返す。場面のファイルが無い・登録されないときは例外。"""
    d = project.get().scenes_dir
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))   # 場面から _common などを import できるようにする
    for n in sorted(set(names)):
        if n in REGISTRY:
            continue
        f = d / f"{n}.py"
        if not f.exists():
            raise FileNotFoundError(f"場面 {n} のファイルが無い: {f}")
        _import_file(f, f"lv_scene_{n}")
        if n not in REGISTRY:
            raise KeyError(f"{f} が register() で {n} を登録していない")
    return REGISTRY
