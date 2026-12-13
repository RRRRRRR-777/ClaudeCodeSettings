import type { ClientElements, RenderElement } from 'claude-code'

import type { SessionSection, SessionTab } from '../types'
import { iconOf } from './icons'

/** 明るい画面でも暗い画面でも、文字の読みやすさを変えない薄い灰色。 */
const SELECTED_BACKGROUND = 'rgba(135, 135, 135, 0.22)'

/** 押せる範囲を左へ広げて印に重ねる幅(文字数)。印の幅と余白より広くする。 */
const ICON_COLUMNS = 3

type SessionListProps = {
  elements: Pick<ClientElements, 'Box' | 'Button' | 'Text'>
  sections: readonly SessionSection[]
  selectedId?: string | null
  onOpen: (tab: SessionTab) => Promise<void> | void
}

/**
 * 見出しつきのセッション一覧。キー操作つきの一覧と、それが使えないときの一覧の両方が使う。
 * `Client` に渡る部品の表には `Svg` が無いが、デスクトップの画面は `Client` の中の `Svg` を描くので、
 * 要素を直接組み立てる。ただし `Client` の中の `Button` に `Svg` を入れると、子要素がすべて捨てられて
 * ラベルの文字だけになる。そのため印は `Button` の外に置き、`Button` を印の上まで広げる。
 */
export const sessionList = ({
  elements: { Box, Button, Text },
  sections,
  selectedId = null,
  onOpen,
}: SessionListProps) => {
  const row = (tab: SessionTab) => {
    const icon: RenderElement = { type: 'Svg', props: iconOf(tab.state) }
    const background =
      tab.id === selectedId ? { backgroundColor: SELECTED_BACKGROUND } : {}

    return (
      <Box
        key={`row-${tab.id}`}
        flexDirection="row"
        alignItems="center"
        gap="xs"
        {...background}
      >
        <Box flexShrink={0} paddingLeft="xs">
          {icon}
        </Box>
        <Box
          flexDirection="column"
          flexGrow={1}
          flexShrink={1}
          minWidth={0}
          marginLeft={-ICON_COLUMNS}
        >
          <Button key={tab.id} plain onPress={() => onOpen(tab)}>
            <Box paddingLeft={ICON_COLUMNS} paddingRight="xs" paddingY="xs">
              <Text wrap="truncate-end">{tab.title}</Text>
            </Box>
          </Button>
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {sections.map(section => (
        <Box key={section.title} flexDirection="column">
          <Box paddingX="xs" paddingTop="sm">
            <Text size="footnote" dimColor>
              {section.title}
            </Text>
          </Box>
          {section.tabs.map(row)}
        </Box>
      ))}
    </Box>
  )
}
