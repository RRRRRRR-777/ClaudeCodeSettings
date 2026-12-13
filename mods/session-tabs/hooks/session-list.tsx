import type { ClientElements, RenderElement } from 'claude-code'

import type { SessionTab, TabAction } from '../types'
import { iconOf } from './icons'
import type { Line } from './layout'
import { ACTION_LABELS } from './menu'

/** 明るい画面でも暗い画面でも、文字の読みやすさを変えない薄い灰色。 */
const SELECTED_BACKGROUND = 'rgba(135, 135, 135, 0.22)'
const HOVER_BACKGROUND = 'rgba(135, 135, 135, 0.12)'

/** メニューの文字を、行のタイトルより右にそろえる幅(文字数)。 */
const MENU_INDENT = 4

type SessionListProps = {
  elements: Pick<ClientElements, 'Box' | 'Button' | 'Text'>
  lines: readonly Line[]
  selectedId?: string | null
  /** 渡すと、行を `Button` にする。渡さないと、行は押した位置を受け取る側が扱う。 */
  onOpen?: (tab: SessionTab) => Promise<void> | void
  onAction?: (tab: SessionTab, action: TabAction) => void
}

/**
 * 見出しつきのセッション一覧。長押しのできる一覧と、それが使えないときの一覧の両方が使う。
 * `Client` に渡る部品の表には `Svg` が無いが、デスクトップの画面は `Client` の中の `Svg` を描くので、
 * 要素を直接組み立てる。
 */
export const sessionList = ({
  elements: { Box, Button, Text },
  lines,
  selectedId = null,
  onOpen,
  onAction,
}: SessionListProps) => {
  const row = (tab: SessionTab, height: number) => {
    const icon: RenderElement = { type: 'Svg', props: iconOf(tab.state) }
    const isSelected = tab.id === selectedId
    const title = <Text wrap="truncate-end">{tab.title}</Text>

    return (
      <Box
        key={`row-${tab.id}`}
        height={height}
        flexShrink={0}
        flexDirection="row"
        alignItems="center"
        gap="xs"
        paddingX="xs"
        {...(isSelected
          ? { backgroundColor: SELECTED_BACKGROUND }
          : { hover: { backgroundColor: HOVER_BACKGROUND } })}
      >
        <Box flexShrink={0}>{icon}</Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          {onOpen === undefined ? (
            title
          ) : (
            <Button key={tab.id} plain onPress={() => onOpen(tab)}>
              {title}
            </Button>
          )}
        </Box>
      </Box>
    )
  }

  const lineOf = (line: Line) => {
    if (line.kind === 'row') {
      return row(line.tab, line.height)
    }

    if (line.kind === 'heading') {
      return (
        <Box
          key={`heading-${line.title}`}
          height={line.height}
          flexShrink={0}
          flexDirection="column"
          justifyContent="flex-end"
          paddingX="xs"
        >
          <Text size="footnote" dimColor>
            {line.title}
          </Text>
        </Box>
      )
    }

    if (line.kind === 'note') {
      return (
        <Box
          key={`note-${line.tab.id}`}
          height={line.height}
          flexShrink={0}
          flexDirection="column"
          justifyContent="center"
          paddingLeft={MENU_INDENT}
        >
          <Box paddingX="xs">
            <Text dimColor>{line.text}</Text>
          </Box>
        </Box>
      )
    }

    const { tab, action, height } = line

    // 文字だけの `Button` は画面側で中央にそろうため、`Box` に入れて左にそろえる。
    return (
      <Box
        key={`action-${action}`}
        height={height}
        flexShrink={0}
        flexDirection="column"
        justifyContent="center"
        paddingLeft={MENU_INDENT}
      >
        <Button key={action} plain onPress={() => onAction?.(tab, action)}>
          <Box paddingX="xs">
            <Text>{ACTION_LABELS[action]}</Text>
          </Box>
        </Button>
      </Box>
    )
  }

  return <Box flexDirection="column">{lines.map(lineOf)}</Box>
}
