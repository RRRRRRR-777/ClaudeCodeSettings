import type { SessionSection, SessionTab, TabAction } from '../types'

/** 行の高さ(文字の行数)。描画と、押した位置から行を求める計算の両方で使う。 */
const HEIGHTS = { heading: 1.8, row: 1.6, action: 1.6, note: 1.6 } as const

export type Line =
  | { kind: 'heading'; height: number; title: string }
  | { kind: 'row'; height: number; tab: SessionTab }
  | { kind: 'action'; height: number; tab: SessionTab; action: TabAction }
  | { kind: 'note'; height: number; tab: SessionTab; text: string }

/** 一覧を、上から順に描く行の並びに直す。メニューは、開いた行のすぐ下に入れる。 */
export const linesOf = (
  sections: readonly SessionSection[],
  menuId: string | null = null,
): Line[] =>
  sections.flatMap(({ title, tabs }): Line[] => [
    { kind: 'heading', height: HEIGHTS.heading, title },
    ...tabs.flatMap((tab): Line[] => [
      { kind: 'row', height: HEIGHTS.row, tab },
      ...(tab.id === menuId
        ? [
            ...tab.menu.map(
              (action): Line => ({
                kind: 'action',
                height: HEIGHTS.action,
                tab,
                action,
              }),
            ),
            ...(tab.menuNote === null
              ? []
              : [
                  {
                    kind: 'note',
                    height: HEIGHTS.note,
                    tab,
                    text: tab.menuNote,
                  } as const,
                ]),
          ]
        : []),
    ]),
  ])

/** 上端からの距離(文字の行数)にあるセッションを返す。見出し、メニュー、余白なら undefined。 */
export const tabAt = (
  lines: readonly Line[],
  y: number,
): SessionTab | undefined => {
  let bottom = 0
  const line = lines.find(({ height }) => {
    bottom += height

    return y < bottom
  })

  return y >= 0 && line?.kind === 'row' ? line.tab : undefined
}
