# lecture-video scripts

講義動画の制作パイプライン。原稿から、音声合成、時刻表、字幕、図の描画、MP4、音声認識での照合までを作業フォルダ（project）単位で行う。
題材に依存するもの（場面の描画、章名、題名、色）は project 側に置き、この scripts は題材を知らない。

## 環境構築

Apple Silicon の macOS を前提とする。音声合成と認識に mlx を使う。

| 手順 | コマンド |
|---|---|
| ffmpeg | `brew install ffmpeg` |
| venv | `uv venv ~/.local/share/lecture-video/venv --python 3.12` |
| 依存 | `uv pip install --python ~/.local/share/lecture-video/venv/bin/python -r requirements.txt` |
| モデル | 初回の実行時に Hugging Face から取得する。合成 `mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-bf16`、認識 `mlx-community/whisper-large-v3-turbo` |

- Python は 3.11 以上（設定に標準の `tomllib` を使う）。
- フォントは既定で macOS のヒラギノ角ゴシック、次に Noto Sans CJK を探す。別のフォントは `project.toml` の `[fonts]` で指定する。
- 以降の `python` は上の venv の Python を指す。

## project フォルダの構成

| パス | 役割 | 必須 |
|---|---|---|
| `project.toml` | 章、フォント、色、領域、音声、認識の設定 | 必須 |
| `script.txt` | 原稿 | 必須 |
| `scenes/<場面>.py` | 場面の描画 | 必須 |
| `scenes/_*.py` | 場面から共通に import する部品。場面として読まれない | 任意 |
| `readings.tsv` | 読み替え辞書 | 任意 |
| `required.tsv` | 必須語の辞書 | 任意 |
| `build/` | 生成物。`--build <dir>` で project の外へ出せる | 自動 |

`example/` が最小の project（2場面、5区間）。

## project.toml

| 表 | 主な項目 | 内容 |
|---|---|---|
| `[[chapters]]` | `id`, `name` | 章。数と名前は自由。画面下の章バーに出る。無ければ章バーを描かない |
| `[tags.<キー>]` | `label`, `color` | 見出し右上の札。場面の `tag=` から参照する |
| `[colors]` | `text`, `gray`, `accent`, `sub_bg`, `bar_line`, `bar_inactive`, `track`, `bg` | 画面の基本色 |
| `[palette]` | 任意の名前 | 題材の色の割り当て。場面から `project.get().palette["名前"]` で読む |
| `[text_safe]` | `"#5DADE2" = "#2E86C1"` | 白地で読みにくい色を、文字にするときだけ濃い色に替える |
| `[fonts]` | `regular`, `bold` | フォントのパス。project からの相対パスも可 |
| `[layout]` | `fig`, `sub`, `bar_y0`, `header_h`, `title_size`, `margin_x` | 図の領域、字幕帯、章バー、見出し帯 |
| `[video]` | `width`, `height`, `fps`, `fade`, `crf`, `preset`, `audio_bitrate` | 本編の書き出し |
| `[mobile]` | `width`, `height`, `fps`, `crf`, `preset`, `audio_bitrate`, `max_mb` | `--mobile` の版。既定は 1280x720、15fps、CRF30、64k、上限30MB |
| `[subtitle]` | `size`, `max_cols`, `max_lines`, `line_gap` | 字幕の大きさと折り返し |
| `[tts]` | `model`, `speaker`, `language`, `instruct`, `sample_rate`, `trim_db`, `trim_keep`, `default_pause` | 音声合成と無音の切り詰め |
| `[asr]` | `model`, `language`, `threshold`, `max_retakes` | 認識モデル、一致率の閾値（既定0.9）、自動の取り直しの最大回数（既定3） |
| `[paths]` | `script`, `readings`, `required`, `build`, `scenes` | ファイル名の変更 |
| `[tools]` | `ffmpeg`, `ffprobe` | 空なら PATH から探す |

座標はすべて `[video]` の幅と高さの画面上の値。既定は 1920x1080 で、`[layout]` もこれに合わせてある。

## 原稿の書式（script.txt）

| 行 | 書式 | 意味 |
|---|---|---|
| 章 | `== chapter <id>` | `[[chapters]]` の id。以降の区間がこの章に属する |
| 区間の見出し | `-- <場面> <段階> [pause=秒] [anim=名前] [must=語\|語]` | 次の1行が字幕の文面になる |
| 字幕の文面 | 1行 | 字幕にはそのまま出す。読み上げは読み替えを当てた文 |
| コメント | `# ...` | 無視する |

| 見出しのオプション | 内容 |
|---|---|
| `pause` | 区間の音声のあとの無音の秒数。既定は `[tts] default_pause` |
| `anim` | 場面の `anims` の名前。区間内の秒から描画の引数を作る |
| `must` | 認識結果に必ず現れるべき語。`\|` 区切り |

段階（step）は場面ごとの累積の番号。場面の `draw(c, step)` は、その段階までの要素をすべて描く。

## 読み替え辞書（readings.tsv）

| 項目 | 内容 |
|---|---|
| 書式 | `左<TAB>右`。1行1組 |
| 動作 | 字幕の文面に上から順に当てて読み上げ文を作る。字幕には当てない |
| 順序 | 長い語を先に書く（短い語が先に当たると長い語に届かない） |
| 認識の照合 | 同じ辞書を読み上げ文と認識結果の両方に当て、ひらがなに直して比べる |

## 必須語（must と required.tsv）

| 指定 | 書式 | 効き方 |
|---|---|---|
| 区間ごと | 見出しの `must=語\|語` | その区間だけ |
| 辞書 | `required.tsv` に `語<TAB>別表記,別表記` | 字幕の文面にその語がある区間すべて |

- 判定は認識結果の表記で行う。カタカナはひらがなに揃え、空白と句読点は無視し、長音記号は残す。漢字は読みに直さない。
- 読みで比べないのは、「シュタイナー」が「主体な」と認識されたときに、読みが同じになって一致扱いになるのを避けるため。
- 認識がひらがなや別の表記で出る語は、辞書の2列目に許す表記を書く。例: `人智学<TAB>じんちがく`
- 必須語が無い区間は、一致率が高くても不一致とする。

## 主なコマンド

`P` は project のパス。`--build <dir>` を付けると生成物を project の外に出せる。

| 目的 | コマンド |
|---|---|
| 全編を作る | `python build.py --project P --all` |
| 本編とモバイル版を同時に出す | `python build.py --project P --all --mobile` |
| 照合と自動の取り直しを含める | `python build.py --project P --all --asr [--retakes N]` |
| 並列数を指定する | `python build.py --project P --all --jobs 8`（既定は CPU 数の半分） |
| 場面のキャッシュを使わず描き直す | `python build.py --project P --all --no-cache` |
| 従来の1本流しで書き出す（検証用） | `python build.py --project P --all --serial` |
| 一部の場面だけ | `python build.py --project P --scenes a,b` |
| 時刻表・SRT・原稿だけ | `python build.py --project P --all --no-video` |
| 区間の音声を取り直す | `python build.py --project P --all --redo s018,s097` |
| 静止画で場面を確かめる | `python preview.py --project P a b [--steps 3,11]` |
| 不一致の区間だけ取り直す | `python retake.py --project P [s018,s097] [--max N]` |
| 照合だけ（取り直さない） | `python asr_check.py --project P [--scenes a,b]` |
| 完成 MP4 を通しで照合 | `python final_asr.py --project P [--video 相対パス]` |
| MP4 から静止画を抜く | `python extract_frames.py --project P VIDEO OUTDIR --timeline TL.json --at 場面:段階:+0.3` |
| 原稿の解析だけ見る | `python script_parser.py --project P` |
| 字幕の割り振りだけ見る | `python subtitles.py --project P` |

### 出力

| ファイル | 内容 |
|---|---|
| `<name>.mp4` | 本編。H.264 CRF18、AAC 192k |
| `<name>_mobile.mp4` | `--mobile`。720p、15fps、CRF30、モノラル64k、`format=yuv420p` つき。30MB 以上なら警告 |
| `<name>.srt`, `<name>_script.md` | 字幕、時刻付き原稿 |
| `timeline.json`, `narration.wav` | 時刻表、連結した音声 |
| `asr_report.md` | 照合の報告（不一致、かな数の外れ値、全区間、正規化後の差分） |
| `piece_cache/` | 場面ごとの映像片のキャッシュ（`<キー>.mp4`）。下の「場面ごとの並列描画とキャッシュ」を参照 |
| `audio/raw/`, `asr_cache/` | 合成と認識のキャッシュ。読み上げ文と話者設定、音声の中身で引く |

### 自動の取り直し

| 項目 | 内容 |
|---|---|
| 対象 | 一致率が `[asr] threshold` 未満、または必須語が認識結果に無い区間 |
| 回数 | 最大 `--retakes` 回（既定は `max_retakes`）。一致した時点で止める |
| 残す音声 | 採点値が最も高い合成結果。必須語が欠けた合成は 0.5 を超えない |
| 一致率の正規化 | ひらがなに直す。長音記号は直前のかなの母音に開く（落とさない） |
| 限界 | 通し認識（final_asr）では、区間の端の語が隣の区間に寄ることがある。末尾の無音で「ご視聴ありがとうございました」のような幻聴が出ることがある |

## 場面ごとの並列描画とキャッシュ

| 項目 | 内容 |
|---|---|
| 片 | 連続する同じ場面の区間を1つの映像片（H.264 yuv420p、同じ fps・解像度・GOP）にする。同じ場面でも間に別の場面を挟めば別の片 |
| 並列 | 片を `multiprocessing`（spawn）で `--jobs N` 並列に作る。既定は CPU 数の半分。各 ffmpeg のスレッド数は CPU 数 ÷ 並列数 |
| 連結 | ffmpeg concat demuxer（`-c copy`）で片をつなぎ、`narration.wav` を AAC にして本編にする。`--mobile` は連結済みの映像から変換する |
| 境目 | 片の開始フレームは `round(場面の開始秒 × fps)`。片のフレーム数は次の片の開始フレームとの差。合計は総フレーム数に一致し、音声との尺のずれは1フレーム以内 |
| 置き場所 | `<build>/piece_cache/<キー>.mp4`。`--build` で変えられる。古い片は自動では消さない（`piece_cache/` を消せば全場面を描き直す） |
| キー | 場面のソース（`scenes/<場面>.py` と `scenes/_*.py`）、片の区間の文面・段階・anim・字幕・場面内の相対時刻と刻みとの位相・フレーム数、`project.toml` の `video` `colors` `text_safe` `palette` `layout` `subtitle` `chapters` `tags` `fonts`、フォントのパス、共通部品（`canvas` `layout` `parts` `render` `scenekit` `subtitles` `pieces` `outputs`）のソースのハッシュ |
| キーに入れないもの | 音声合成・認識・モバイル・パスの設定、動画全体の中での位置。そのため前の場面が長くなっても、刻みとの位相が同じなら後の片は再利用する |
| ログ | `[video] 片 N: 再利用 n / 描き直し m` |

テストは `python -m unittest discover -s tests`（`scripts/` で実行）。

## 場面モジュールの書き方

`<project>/scenes/<場面>.py` で `register(SceneSpec(...))` を呼ぶ。場面名はファイル名と同じにする。

```python
from scenekit import SceneSpec, register
from parts import axis, dot_label, card
import project

PAL = project.get().palette

def draw(c, step, **params):          # step までの要素をすべて描く
    fx = axis(c, 260, 1660, 520, 0, 10)
    dot_label(c, fx(4), 520, PAL["A"], ["Aさん", "4点"])

register(SceneSpec(name="scores", draw=draw, title="得点を点で示す", tag="example"))
```

| SceneSpec の項目 | 内容 |
|---|---|
| `name` | 場面名。原稿の `<場面>` と一致させる |
| `draw(c, step, **params)` | 描画関数。`c` は Canvas。`params` は anim が渡す値 |
| `title` | 見出し。文字列、または step を受けて文字列を返す関数 |
| `tag` | `[tags]` のキー。文字列、2つまでのリスト、または step を受けて返す関数 |
| `progress` | `{step: (x0, y0, x1, y1)}`。その段階の無音の間にバーを左から塗る。台は `parts.progress` で描く |
| `anims` | `{名前: 関数(区間内の秒) -> params}`。原稿の `anim=名前` で使う |
| `allow_overlap` | 重なりを許す文字ラベルの組 |

- 場面は原稿に現れたものだけを読み込む。1つのファイルから複数の名前を登録してもよい。
- `_` で始まるファイルは場面として読まれない。共通の色や部品を置く（`from _common import ...` で使える）。
- 描画の自動検査は、図の領域 `[layout] fig` の外への描画と、文字どうしの重なりを指摘する。`build.py` と `preview.py` が出す。
- 検査のためにラベルは `label=` を付ける。検査の対象にしない飾りは `check=False`。

### 共通の描画部品

| 部品 | 場所 | 内容 |
|---|---|---|
| 文字、折り返し、複数行 | `Canvas.text`, `wrap`, `lines` | 外接矩形を記録する |
| 矩形、円、多角形、線、破線 | `Canvas.rect`, `circle`, `polygon`, `line`, `dashed` | 2倍描画で縮小し、縁をなめらかにする |
| 矢印 | `Canvas.arrow(both=True)` | 片矢印、両矢印 |
| 札 | `Canvas.badge` | 角丸の枠つきの文字 |
| 人型アイコン | `Canvas.person` | 色と大きさを指定 |
| 軸と目盛り | `parts.axis` | 値から x への関数を返す |
| 点とラベル | `parts.dot_label` | 点の上か下にラベル |
| カード | `parts.card` | 見出しと本文の枠 |
| 表 | `parts.table` | 罫線、セルの色 |
| 箇条書き | `parts.bullets` | 丸印つき、折り返し |
| 吹き出し | `parts.speech_bubble` | 尾つき |
| プログレスバー | `parts.progress` | 台。塗りは書き出し時に自動 |

## ファイルの一覧

| ファイル | 役割 |
|---|---|
| `build.py` | 全体の入口 |
| `project.py` | 設定の読み込み |
| `scenekit.py` | `SceneSpec` と場面の動的な読み込み |
| `script_parser.py` | 原稿、読み替え辞書、必須語辞書の解析 |
| `tts.py`, `timeline.py` | 合成とキャッシュ、無音の切り詰め、時刻表 |
| `subtitles.py` | 字幕のまとまり分けと時間の割り振り |
| `canvas.py`, `layout.py`, `parts.py`, `render.py` | 描画の土台、画面の共通部分、汎用部品、フレームの組み立て |
| `outputs.py` | 従来方式の MP4、モバイル版の設定、SRT、時刻付き原稿 |
| `pieces.py` | 場面ごとの映像片の割り当て、キャッシュキー、並列描画、連結 |
| `tests/` | 片の割り当てとキャッシュキーのテスト（unittest） |
| `asr_check.py`, `retake.py`, `final_asr.py` | 照合、自動の取り直し、完成 MP4 の通し照合 |
| `preview.py`, `extract_frames.py` | 静止画の確認 |

## 制約

- 場面の境目の1フレーム（場面の最初のフレーム）だけは、従来方式と画素が違う。従来方式は直前の場面の末尾を映し、新方式は場面の冒頭（フェードの開始）から始める。
- 片は場面ごとに独立して描くため、場面のモジュールが別の場面の状態（グローバル変数など）に依存してはいけない。
- 場面のモジュールが `scenes/` の外のファイルを import しても、そのソースはキーに入らない。変えたときは `--no-cache` を使う。
- キャッシュは自動で掃除しない。ffmpeg や x264 のバージョンを変えたときも、`--no-cache` で描き直す。
- 場面の途中で動画全体の位置が半フレームなどずれると位相が変わり、その片は描き直しになる。
