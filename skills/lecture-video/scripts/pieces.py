"""場面ごとの映像片を並列に作り、連結して本編にする。

- 連続する同じ場面の区間 (run) を1つの片にする。片は H.264 yuv420p で、fps・解像度・GOP が全片で同じ。
- 片の境目はフレームの刻みにそろえる: 開始フレーム = round(開始秒 * fps)。片のフレーム数は次の片の開始フレームとの差。
- 片のキャッシュキーは、場面のソース、区間の文面・段階・場面内の相対時刻、描画の設定、共通部品のソースのハッシュ。
  キーが同じ片は <build>/piece_cache/ から再利用する。
"""
import hashlib
import json
import multiprocessing as mp
import os
import subprocess
import sys
import time
from pathlib import Path

import project

HERE = Path(__file__).resolve().parent
# 描画に関わる共通部品。変えると全片を描き直す。
COMMON_SOURCES = ["canvas.py", "layout.py", "parts.py", "render.py", "scenekit.py", "subtitles.py",
                  "pieces.py", "outputs.py"]
# 描画に関わる project.toml の表。tts, asr, mobile, paths, tools は片の中身に影響しない。
RENDER_CONFIG = ["video", "colors", "text_safe", "palette", "layout", "subtitle", "chapters", "tags", "fonts"]
KEY_VERSION = "1"
PHASE_DIGITS = 6


def _sha(*parts):
    h = hashlib.sha256()
    for p in parts:
        b = p if isinstance(p, bytes) else str(p).encode("utf-8")
        h.update(len(b).to_bytes(8, "big"))
        h.update(b)
    return h.hexdigest()


def default_jobs():
    return max(1, (os.cpu_count() or 2) // 2)


# ---- 片の割り当て (純粋関数) ---------------------------------------------------------------

def plan_pieces(tl):
    """時刻表を、連続する同じ場面ごとの片に分ける。

    返り値は片のリスト。各片は dict(scene, seg_lo, seg_hi, f0, f1)。区間は segments[seg_lo:seg_hi]、
    フレームは [f0, f1)。f0 は round(開始秒 * fps)、先頭の片は 0、最後の片の f1 は総フレーム数。
    フレーム数が 0 になる片は作らない。片どうしに隙間も重なりも無く、フレーム数の合計は総フレーム数に一致する。
    """
    segs, fps, total = tl["segments"], tl["fps"], tl["frames"]
    runs = []
    for i, s in enumerate(segs):
        if runs and segs[runs[-1][0]]["scene"] == s["scene"]:
            runs[-1][1] = i + 1
        else:
            runs.append([i, i + 1])
    starts = [0 if k == 0 else min(total, max(0, round(segs[lo]["start"] * fps)))
              for k, (lo, _) in enumerate(runs)]
    out = []
    for k, (lo, hi) in enumerate(runs):
        f0 = starts[k]
        f1 = starts[k + 1] if k + 1 < len(runs) else total
        if f1 > f0:
            out.append({"scene": segs[lo]["scene"], "seg_lo": lo, "seg_hi": hi, "f0": f0, "f1": f1})
    return out


# ---- キャッシュキー ------------------------------------------------------------------------

def _q(x):
    return round(float(x), 6)


def piece_signature(tl, piece):
    """片の中身を決める入力。場面内の相対時刻だけを使い、動画全体の中での位置には依存させない。
    ただしフレームの刻みとの位相 (開始秒が刻みからどれだけずれるか) は描画に効くので含める。"""
    segs = tl["segments"][piece["seg_lo"]:piece["seg_hi"]]
    t0, fps = segs[0]["start"], tl["fps"]
    rows = []
    for s in segs:
        rows.append({
            "scene": s["scene"], "step": s["step"], "chapter": s["chapter"], "anim": s.get("anim"),
            "text": s["text"],
            "start": _q(s["start"] - t0), "audio_end": _q(s["audio_end"] - t0), "end": _q(s["end"] - t0),
            "subs": [[_q(b["start"] - t0), _q(b["end"] - t0), b["lines"]] for b in s["subs"]],
        })
    return {"fps": fps, "frames": piece["f1"] - piece["f0"],
            "phase": round(piece["f0"] - t0 * fps, PHASE_DIGITS), "segments": rows}


def scene_source_hash(scenes_dir, scene):
    """場面のソースと、scenes/_*.py の共通部品のソース。"""
    scenes_dir = Path(scenes_dir)
    names = [scenes_dir / f"{scene}.py"] + sorted(scenes_dir.glob("_*.py"))
    parts = []
    for f in names:
        parts += [f.name, f.read_bytes() if f.exists() else b"<missing>"]
    return _sha(*parts)


def common_hash(src_dir=HERE):
    src_dir = Path(src_dir)
    parts = []
    for n in COMMON_SOURCES:
        parts += [n, (src_dir / n).read_bytes()]
    return _sha(*parts)


def config_hash(cfg, font_paths=()):
    sub = {k: cfg.get(k) for k in RENDER_CONFIG}
    return _sha(json.dumps(sub, sort_keys=True, ensure_ascii=False, default=str), *font_paths)


def piece_key(signature, scene_hash, common, config):
    return _sha(KEY_VERSION, json.dumps(signature, sort_keys=True, ensure_ascii=False),
                scene_hash, common, config)[:32]


# ---- 描画と符号化 --------------------------------------------------------------------------

def piece_encode_args(P, path):
    """全片で同じにする符号化設定 (concat -c copy の前提)。"""
    v = P.video
    return ["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
            "-c:v", "libx264", "-preset", v["preset"], "-crf", str(v["crf"]), "-tune", "stillimage",
            "-g", str(int(P.FPS) * 8), "-keyint_min", str(int(P.FPS)), "-pix_fmt", "yuv420p",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
            "-an", "-f", "mp4", str(path)]


def render_piece(job):
    """1つの片を描いて mp4 にする。spawn で動くよう、project を作り直す。"""
    from render import FrameMaker
    P = project.use(job["root"], job["build"])
    tl = job["tl"]
    segs = tl["segments"][job["seg_lo"]:job["seg_hi"]]
    fps = tl["fps"]
    fm = FrameMaker({"segments": segs, "fps": fps})
    tmp = Path(job["out"]).with_suffix(".tmp.mp4")
    cmd = [P.ffmpeg, "-y", "-loglevel", "error", "-threads", str(job["threads"]),
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{P.W}x{P.H}", "-r", str(fps), "-i", "-"]
    cmd += piece_encode_args(P, tmp)
    t0 = time.time()
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    try:
        for k in range(job["f0"], job["f1"]):
            # 片の最初の区間より前の時刻は、その区間の開始として描く (前の場面は混ぜない)
            proc.stdin.write(fm.frame(max(k / fps, segs[0]["start"])).tobytes())
    finally:
        proc.stdin.close()
        rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg が失敗した (片 {job['scene']}, 終了コード {rc})")
    tmp.replace(job["out"])
    return job["scene"], job["f1"] - job["f0"], time.time() - t0


def _run_jobs(jobs_list, jobs, log):
    if not jobs_list:
        return
    done = 0
    if jobs <= 1 or len(jobs_list) == 1:
        results = map(render_piece, jobs_list)
        for scene, n, sec in results:
            done += 1
            log(f"[video] 片 {done}/{len(jobs_list)} {scene} {n} フレーム {sec:.1f}s")
        return
    ctx = mp.get_context("spawn")
    with ctx.Pool(processes=min(jobs, len(jobs_list))) as pool:
        for scene, n, sec in pool.imap_unordered(render_piece, jobs_list):
            done += 1
            log(f"[video] 片 {done}/{len(jobs_list)} {scene} {n} フレーム {sec:.1f}s")
            sys.stdout.flush()


def build_pieces(tl, jobs=None, use_cache=True, log=print):
    """全片を用意し、順に並べた mp4 のパスと (再利用数, 描き直し数) を返す。"""
    P = project.get()
    jobs = jobs or default_jobs()
    cache = P.piece_cache
    cache.mkdir(parents=True, exist_ok=True)
    plan = plan_pieces(tl)
    common = common_hash()
    cfg = config_hash(P.cfg, P.fonts)
    threads = max(1, (os.cpu_count() or 2) // max(1, min(jobs, len(plan))))
    todo, paths = [], []
    reused = 0
    for pc in plan:
        key = piece_key(piece_signature(tl, pc), scene_source_hash(P.scenes_dir, pc["scene"]), common, cfg)
        out = cache / f"{key}.mp4"
        paths.append(out)
        if use_cache and out.exists() and out.stat().st_size > 0:
            reused += 1
            continue
        todo.append({**pc, "out": str(out), "root": str(P.root), "build": str(P.build), "tl": tl,
                     "threads": threads})
    log(f"[video] 片 {len(plan)}: 再利用 {reused} / 描き直し {len(todo)} (並列 {jobs})")
    todo.sort(key=lambda j: j["f0"] - j["f1"])    # 長い片から始めて、待ちを減らす
    _run_jobs(todo, jobs, log)
    return paths, (reused, len(todo))


def concat_pieces(paths, out, ffmpeg):
    lst = Path(out).with_suffix(".concat.txt")
    lst.write_text("".join("file '{}'\n".format(str(p).replace("'", "'\\''")) for p in paths), encoding="utf-8")
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                    "-c", "copy", str(out)], check=True)
    return lst


def write_video_pieces(tl, wav, path, mobile_path=None, jobs=None, use_cache=True, log=print):
    """場面ごとの片を並列に作り、連結して本編 (と --mobile) を書く。"""
    P = project.get()
    from outputs import _mobile_args
    t0 = time.time()
    paths, (reused, rebuilt) = build_pieces(tl, jobs, use_cache, log)
    silent = Path(path).with_suffix(".video_only.mp4")
    lst = concat_pieces(paths, silent, P.ffmpeg)
    subprocess.run([P.ffmpeg, "-y", "-loglevel", "error", "-i", str(silent), "-i", str(wav),
                    "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", P.video["audio_bitrate"],
                    "-ar", "48000", "-movflags", "+faststart", str(path)], check=True)
    log(f"[video] {path} {tl['frames']} フレーム {time.time()-t0:.0f}s (再利用 {reused} / 描き直し {rebuilt})")
    if mobile_path:
        subprocess.run([P.ffmpeg, "-y", "-loglevel", "error", "-i", str(silent), "-i", str(wav),
                        "-map", "0:v", "-map", "1:a"] + _mobile_args(P, mobile_path), check=True)
        mb = Path(mobile_path).stat().st_size / 1e6
        limit = P.mobile["max_mb"]
        flag = "" if mb < limit else f"  警告: {limit}MB 以上。project.toml の [mobile] crf を上げる"
        log(f"[video] {mobile_path} {mb:.1f}MB{flag}")
    silent.unlink()
    lst.unlink()
    return reused, rebuilt
