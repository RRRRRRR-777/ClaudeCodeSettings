import type { TabAction } from '../types'

/** アプリのサイドバーのメニューと同じ文言。 */
export const ACTION_LABELS: Readonly<Record<TabAction, string>> = {
  pin: 'Pin',
  unpin: 'Unpin',
  markRead: 'Mark as read',
  markUnread: 'Mark as unread',
  complete: 'Mark as completed',
  archive: 'Archive',
}

const ACKNOWLEDGE_ACTIONS: Readonly<Record<string, readonly TabAction[]>> = {
  unread: ['markRead'],
  idle: ['markUnread'],
  needs_input: ['complete'],
  failed: ['complete'],
}

/** サイドバーのメニューのうち、その状態で選べる操作を同じ並び順で返す。 */
export const sessionMenu = (state: string, pinned: boolean): TabAction[] => [
  pinned ? 'unpin' : 'pin',
  ...(ACKNOWLEDGE_ACTIONS[state] ?? []),
  'archive',
]

type AppCall = { server: string; tool: string; args: Record<string, unknown> }

/** セッションの操作を、アプリの呼び出しに直す。 */
export const appCallOf = (action: TabAction, id: string): AppCall => {
  const sidebar = (tool: string, args: Record<string, unknown> = {}) => ({
    server: 'ccd_sidebar',
    tool,
    args: { session_id: id, ...args },
  })

  switch (action) {
    case 'pin':
      return sidebar('set_pinned', { pinned: true })
    case 'unpin':
      return sidebar('set_pinned', { pinned: false })
    case 'markRead':
      return sidebar('set_unread', { unread: false })
    case 'markUnread':
      return sidebar('set_unread', { unread: true })
    case 'complete':
      return sidebar('mark_completed')
    case 'archive':
      return {
        server: 'ccd_session_mgmt',
        tool: 'archive_session',
        args: { session_id: id },
      }
  }
}
