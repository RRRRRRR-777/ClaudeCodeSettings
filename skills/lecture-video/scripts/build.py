"""講義動画を1コマンドで作る。

  build.py --project P --all                  全編 -> <build>/lecture_draft.mp4
  build.py --project P --scenes a,b           部分 -> <build>/partial_a_b/
  オプション:
    --no-video         時刻表・SRT・原稿だけ作る
    --jobs N           場面ごとの映像片を N 並列で描く (既定は CPU 数の半分)
    --no-cache         片のキャッシュ (<build>/piece_cache) を使わず、全場面を描き直す
    --serial           従来の方式 (全フレームを1本の ffmpeg へ流す)。検証用
    --mobile           720p・15fps・CRF30・モノラル64k のモバイル版 (<name>_mobile.mp4) も同時に出す
    --asr              音声認識で照合し、不一致の区間を自動で取り直す (最大回数は --retakes か [asr] max_retakes)
    --retakes N        自動の取り直しの最大回数 (0 で照合だけ)
    --redo s018,s097   指定した区間の音声を取り直す
    --name lecture_v2  全編の出力名 (既定 lecture_draft)

手順: 原稿の解析 -> 音声合成 (キャッシュ) -> [照合と取り直し] -> 時刻表 -> 描画の自動検査 -> MP4 -> SRT・時刻付き原稿
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import project  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    project.add_project_arg(ap)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--all", action="store_true")
    g.add_argument("--scenes", help="カンマ区切りの場面名")
    ap.add_argument("--no-video", action="store_true")
    ap.add_argument("--mobile", action="store_true")
    ap.add_argument("--jobs", type=int, help="片の並列数 (既定は CPU 数の半分)")
    ap.add_argument("--no-cache", action="store_true", help="片のキャッシュを使わない")
    ap.add_argument("--serial", action="store_true", help="従来の1本流しの書き出し")
    ap.add_argument("--asr", action="store_true")
    ap.add_argument("--retakes", type=int)
    ap.add_argument("--name", default="lecture_draft")
    ap.add_argument("--redo")
    args = ap.parse_args()
    P = project.use(args.project, args.build)

    from script_parser import parse
    import tts
    import timeline

    segs = parse()
    scenes = None
    if args.scenes:
        scenes = args.scenes.split(",")
        known = {s.scene for s in segs}
        bad = [s for s in scenes if s not in known]
        if bad:
            sys.exit(f"原稿に無い場面: {bad}")
        segs = [s for s in segs if s.scene in scenes]
    od = P.out_dir(scenes)

    if args.redo:
        tts.redo(segs, set(args.redo.split(",")))
    tts.synthesize(segs)
    rows = None
    if args.asr:
        import asr_check
        rows = asr_check.run(segs, od / "asr_report.md", retakes=args.retakes)
    tl = timeline.build(segs, od)
    print(f"[timeline] {od/'timeline.json'} 区間 {len(segs)} 尺 {tl['duration']:.1f}s")

    import render
    import outputs
    problems = set()
    for s in segs:
        for p in render.check(s.scene, s.step, s.chapter):
            problems.add(f"{s.id} {s.scene}{s.step}: {p}")
    for p in sorted(problems):
        print("[check]", p)
    print(f"[check] 自動検査の指摘 {len(problems)} 件")

    base = args.name if scenes is None else "draft"
    outputs.write_srt(tl, od / f"{base}.srt")
    outputs.write_transcript(tl, od / f"{base}_script.md")
    if not args.no_video:
        mp = od / f"{base}_mobile.mp4" if args.mobile else None
        if args.serial:
            outputs.write_video(tl, od / "narration.wav", od / f"{base}.mp4", mp)
        else:
            import pieces
            pieces.write_video_pieces(tl, od / "narration.wav", od / f"{base}.mp4", mp,
                                      jobs=args.jobs, use_cache=not args.no_cache)
    if rows is not None:
        print(f"[asr] 不一致が残った区間 {sum(1 for r in rows if not r['ok'])} ")


if __name__ == "__main__":
    main()
