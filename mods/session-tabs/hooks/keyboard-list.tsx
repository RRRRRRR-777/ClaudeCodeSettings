import type { ClientKeyEvent, ClientModule } from 'claude-code'

import type { SessionSection } from '../types'
import { sessionList } from './session-list'

/** 一覧からMOD本体へ送る依頼。 */
export type ListRequest = { open: string } | { hidePanel: true }

type SelectedId = string | null

/**
 * 上下キーで選び、Enterで開けるセッション一覧。フォーカスがある間だけキーを受け取る。
 * 一覧は数秒ごとに並び変わるので、選択は位置ではなくセッションのidで覚える。
 */
const KeyboardList: ClientModule<{ sections: SessionSection[] }, SelectedId> = (
  { sections },
  surface,
) => {
  const ids = sections.flatMap(section => section.tabs.map(tab => tab.id))
  const request = (message: ListRequest) => surface.post(message)

  const open = (id: string) => {
    surface.setState(null)
    request({ open: id })
  }

  const move = (step: 1 | -1) => {
    const current = ids.indexOf(surface.state ?? '')
    const target = current === -1 ? 0 : current + step
    surface.setState(ids[target] ?? surface.state ?? null)
  }

  const onKey = ({ key, meta, ctrl, shift }: ClientKeyEvent) => {
    // フォーカスがある間はアプリにキーが届かないので、パネルを隠す ⌘. をここで受ける。
    if (meta && key === '.') {
      request({ hidePanel: true })
    }

    if (meta || ctrl || shift) {
      return
    }

    if (key === 'down') {
      move(1)
    }

    if (key === 'up') {
      move(-1)
    }

    if (key === 'return' && ids.includes(surface.state ?? '')) {
      open(surface.state ?? '')
    }
  }

  surface.onKey(onKey)

  return sessionList({
    elements: surface.elements,
    sections,
    selectedId: surface.state,
    onOpen: tab => open(tab.id),
  })
}

export default KeyboardList
