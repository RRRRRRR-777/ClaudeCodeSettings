"""作業フォルダ (project) の設定を読み込む。

設定は <project>/project.toml。無い項目は DEFAULTS で補う。
コマンドは最初に use(<project>) を呼び、以降は get() で同じ設定を使う。
"""
import copy
import shutil
import tomllib
from pathlib import Path

FONT_REGULAR = [
    "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
    "C:/Windows/Fonts/YuGothR.ttc",
]
FONT_BOLD = [
    "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
    "C:/Windows/Fonts/YuGothB.ttc",
]

DEFAULTS = {
    "paths": {"script": "script.txt", "readings": "readings.tsv", "required": "required.tsv",
              "build": "build", "scenes": "scenes"},
    "tools": {"ffmpeg": "", "ffprobe": ""},
    "video": {"width": 1920, "height": 1080, "fps": 30, "fade": 0.4,
              "crf": 18, "preset": "medium", "audio_bitrate": "192k"},
    "mobile": {"width": 1280, "height": 720, "fps": 15, "crf": 30, "preset": "slow",
               "audio_bitrate": "64k", "max_mb": 30},
    "tts": {"model": "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-bf16",
            "speaker": "ono_anna", "language": "Japanese",
            "instruct": "落ち着いた大学の講師の口調で、はっきりと、ややゆっくり話す。",
            "sample_rate": 24000, "trim_db": -40.0, "trim_keep": 0.05, "default_pause": 0.6},
    "asr": {"model": "mlx-community/whisper-large-v3-turbo", "language": "ja",
            "threshold": 0.9, "max_retakes": 3},
    "fonts": {"regular": "", "bold": ""},
    "colors": {"text": "#1A1A1A", "gray": "#555555", "accent": "#1F3A93", "sub_bg": "#F2F2F2",
               "bar_line": "#DDDDDD", "bar_inactive": "#A0A0A0", "track": "#E3E3E3", "bg": "#FFFFFF"},
    "text_safe": {},     # 文字にするとき濃い色に替える色の対応 {"#5DADE2": "#2E86C1"}
    "palette": {},       # 題材の色の割り当て。場面から get().palette["名前"] で読む
    "layout": {"margin_x": 80, "header_h": 110, "title_size": 44, "title_min_size": 30,
               "fig": [80, 130, 1840, 790], "sub": [810, 950], "bar_y0": 975, "chapter_size": 28,
               "progress_label": "考える時間"},
    "subtitle": {"size": 40, "max_cols": 34, "max_lines": 2, "line_gap": 12},
    "chapters": [],      # [{id=, name=}, ...]
    "tags": {},          # {キー: {label=, color=}}
}

_current = None


def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def _find_font(configured, candidates, root, what):
    cands = ([configured] if configured else []) + candidates
    for p in cands:
        q = Path(p)
        if not q.is_absolute():
            q = root / q
        if q.exists():
            return str(q)
    raise FileNotFoundError(f"{what}のフォントが見つからない。project.toml の [fonts] に指定する")


class Project:
    def __init__(self, root, build=None):
        self.root = Path(root).expanduser().resolve()
        f = self.root / "project.toml"
        if not f.exists():
            raise FileNotFoundError(f"{f} が無い")
        self.cfg = _merge(DEFAULTS, tomllib.loads(f.read_text(encoding="utf-8")))
        c = self.cfg
        p = c["paths"]
        self.script = self.root / p["script"]
        self.readings = self.root / p["readings"]
        self.required = self.root / p["required"]
        self.build = Path(build).expanduser().resolve() if build else self.root / p["build"]
        self.scenes_dir = self.root / p["scenes"]
        self.audio = self.build / "audio"
        self.audio_raw = self.audio / "raw"
        self.asr_cache = self.build / "asr_cache"
        self.check = self.build / "check"
        self.piece_cache = self.build / "piece_cache"
        t = c["tools"]
        self.ffmpeg = t["ffmpeg"] or shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
        self.ffprobe = t["ffprobe"] or shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
        v = c["video"]
        self.W, self.H, self.FPS, self.fade = v["width"], v["height"], v["fps"], v["fade"]
        self.video, self.mobile = v, c["mobile"]
        self.tts, self.asr = c["tts"], c["asr"]
        self.SR = c["tts"]["sample_rate"]
        self.colors, self.palette, self.text_safe = c["colors"], c["palette"], c["text_safe"]
        self.layout, self.subtitle = c["layout"], c["subtitle"]
        self.chapters = [(x["id"], x["name"]) for x in c["chapters"]]
        self.tags = c["tags"]
        self._fonts = None

    @property
    def fonts(self):
        if self._fonts is None:
            f = self.cfg["fonts"]
            self._fonts = (_find_font(f["regular"], FONT_REGULAR, self.root, "標準"),
                           _find_font(f["bold"], FONT_BOLD, self.root, "太字"))
        return self._fonts

    @property
    def fig(self):
        return tuple(self.layout["fig"])

    def out_dir(self, scenes):
        """全編は build/ 直下、部分書き出しは build/partial_<場面>/。"""
        if scenes is None:
            return self.build
        return self.build / ("partial_" + "_".join(scenes))


def use(root, build=None):
    global _current
    _current = Project(root, build)
    return _current


def get():
    if _current is None:
        raise RuntimeError("project.use(<dir>) が呼ばれていない")
    return _current


def add_project_arg(ap):
    ap.add_argument("--project", required=True, help="作業フォルダ (project.toml があるフォルダ)")
    ap.add_argument("--build", help="生成物の出力先 (既定は <project>/build。project の外に出したいときに使う)")
