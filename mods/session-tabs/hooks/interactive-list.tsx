import type { ClientModule } from 'claude-code'

import type { SessionSection, SessionTab, TabAction } from '../types'
import { linesOf, tabAt } from './layout'
import { sessionList } from './session-list'

/** 長押しとみなす時間。アプリのほかの長押しと同じにする。 */
const LONG_PRESS_MS = 500

type Press = { tabId: string | undefined; stopTimer: () => void }

type ListState = {
  selectedId: string | null
  menuId: string | null
  /** 押している間の記録。離すのが次の描画より早くても読めるよう、描画を待たずに書き換える。 */
  gesture: { press: Press | null }
}

const newState = (): ListState => ({
  selectedId: null,
  menuId: null,
  gesture: { press: null },
})

/**
 * 押すと移り、長押しか右クリックでメニューを開く一覧。
 * `Button` の上で押した位置は `Client` に届かないため、行は `Button` にせず、位置から求める。
 */
const InteractiveList: ClientModule<
  { sections: SessionSection[] },
  ListState
> = ({ sections }, surface) => {
  const drawn = surface.state ?? newState()

  if (surface.state === undefined) {
    surface.setState(drawn)
  }

  const { gesture } = drawn
  const lines = linesOf(sections, drawn.menuId)
  const tabs = sections.flatMap(section => section.tabs)
  const change = (next: Partial<ListState>) =>
    surface.setState({ ...(surface.state ?? drawn), ...next })
  const isMenuOpen = lines.some(({ kind }) => kind === 'action')

  const endPress = () => {
    const { press } = gesture
    press?.stopTimer()
    gesture.press = null

    return press
  }

  const openMenu = (tabId: string | undefined) => {
    endPress()
    change({ menuId: tabId ?? null })
  }

  surface.onPointer(event => {
    const tab = tabAt(lines, event.fine?.y ?? event.y + 0.5)

    if (event.type === 'down') {
      endPress()

      // macOS では、control を押しながらのクリックも右クリックとして扱う。
      if (event.button === 'right' || event.ctrl === true) {
        openMenu(tab?.id)
      } else if (event.button === 'left') {
        const tabId = tab?.id
        const stopTimer = surface.every(LONG_PRESS_MS, () => openMenu(tabId))
        gesture.press = { tabId, stopTimer }
      }

      return
    }

    if (event.type === 'move' && gesture.press?.tabId !== tab?.id) {
      endPress()

      return
    }

    if (event.type !== 'up') {
      return
    }

    const press = endPress()

    if (press === null) {
      return
    }

    if (isMenuOpen) {
      change({ menuId: null })
    } else if (tab !== undefined && press.tabId === tab.id) {
      surface.post({ open: tab.id })
    }
  })

  surface.onKey(({ key, ctrl, shift, meta }) => {
    if (key === '.' && meta === true) {
      surface.post({ hidePanel: true })

      return
    }

    if (ctrl === true || shift === true || meta === true) {
      return
    }

    const { selectedId } = surface.state ?? drawn
    const index = tabs.findIndex(({ id }) => id === selectedId)

    if (key === 'return' && index !== -1) {
      surface.post({ open: tabs[index]?.id ?? null })
    } else if (key === 'up' || key === 'down') {
      const moved = index + (key === 'down' ? 1 : -1)
      const next = tabs[Math.min(Math.max(moved, 0), tabs.length - 1)]
      change({ selectedId: next?.id ?? null, menuId: null })
    }
  })

  const choose = (tab: SessionTab, action: TabAction) => {
    change({ menuId: null })
    surface.post({ action, id: tab.id })
  }

  return sessionList({
    elements: surface.elements,
    lines,
    selectedId: drawn.selectedId,
    onAction: choose,
  })
}

export default InteractiveList
