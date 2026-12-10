"""MP4、SRT、時刻付き原稿の書き出し。すべて timeline.json から作る。"""
import subprocess
import sys
import time

import project
from render import FrameMaker


def fmt_srt(t):
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def fmt_mmss(t):
    m, s = divmod(t, 60)
    return f"{int(m):02d}:{s:05.2f}"


def write_srt(tl, path):
    out, n = [], 0
    for seg in tl["segments"]:
        for sb in seg["subs"]:
            n += 1
            out.append(f"{n}\n{fmt_srt(sb['start'])} --> {fmt_srt(sb['end'])}\n" + "\n".join(sb["lines"]) + "\n")
    path.write_text("\n".join(out), encoding="utf-8")


def write_transcript(tl, path):
    rows = ["# 時刻付き原稿", "", f"全体の尺: {fmt_mmss(tl['duration'])}", "",
            "| 開始 | 章 | 場面 | id | 文面 |", "|---|---|---|---|---|"]
    for s in tl["segments"]:
        rows.append(f"| {fmt_mmss(s['start'])} | {s['chapter']} | {s['scene']} {s['step']} | {s['id']} | {s['text']} |")
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")


def _main_args(P, path):
    v = P.video
    return ["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
            "-c:v", "libx264", "-preset", v["preset"], "-crf", str(v["crf"]), "-tune", "stillimage",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
            "-c:a", "aac", "-b:a", v["audio_bitrate"], "-ar", "48000", "-movflags", "+faststart", str(path)]


def _mobile_args(P, path):
    m = P.mobile
    # format=yuv420p は必須: 無いと rawvideo (rgb24) から yuv444p になり、再生できない端末がある
    return ["-vf", f"scale={m['width']}:{m['height']}:out_color_matrix=bt709:out_range=tv,format=yuv420p",
            "-r", str(m["fps"]), "-c:v", "libx264", "-preset", m["preset"], "-crf", str(m["crf"]),
            "-tune", "stillimage", "-c:a", "aac", "-b:a", m["audio_bitrate"], "-ac", "1",
            "-movflags", "+faststart", str(path)]


def write_video(tl, wav, path, mobile_path=None, log=print):
    """MP4 を書き出す。mobile_path があれば、同じフレームからモバイル版 (720p・15fps・CRF30・モノラル64k) も出す。"""
    P = project.get()
    n = tl["frames"]
    cmd = [P.ffmpeg, "-y", "-loglevel", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{P.W}x{P.H}", "-r", str(tl["fps"]), "-i", "-",
           "-i", str(wav)] + _main_args(P, path)
    if mobile_path:
        cmd += _mobile_args(P, mobile_path)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    fm = FrameMaker(tl)
    t0 = time.time()
    try:
        for k in range(n):
            proc.stdin.write(fm.frame(k / tl["fps"]).tobytes())
            if k % 900 == 0 and k:
                el = time.time() - t0
                log(f"[video] {k}/{n} フレーム {k/el:.0f} fps")
                sys.stdout.flush()
    finally:
        proc.stdin.close()
        rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg が失敗した (終了コード {rc})")
    log(f"[video] {path} {n} フレーム {time.time()-t0:.0f}s")
    if mobile_path:
        mb = mobile_path.stat().st_size / 1e6
        limit = P.mobile["max_mb"]
        flag = "" if mb < limit else f"  警告: {limit}MB 以上。project.toml の [mobile] crf を上げる"
        log(f"[video] {mobile_path} {mb:.1f}MB{flag}")
