"""この project の場面で共通に使う色。題材の色は project.toml の [palette] に置き、ここで名前を付けて取り出す。"""
import project

PAL = project.get().palette
