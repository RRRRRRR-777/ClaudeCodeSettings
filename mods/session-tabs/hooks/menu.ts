import type { SessionTab, TabAction } from '../types'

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

type MenuSource = { state: string; pinned: boolean }

type ArchiveMenu = { actions: TabAction[]; note: string | null }

/** 実行中と固定中は、アプリが MOD からのアーカイブを必ず断るので、代わりに案内を出す。 */
const archiveMenu = ({ state, pinned }: MenuSource): ArchiveMenu => {
  if (state === 'working') {
    return { actions: [], note: 'Archive は実行が終わってから' }
  }

  return pinned
    ? { actions: [], note: 'Archive は Unpin してから' }
    : { actions: ['archive'], note: null }
}

/** サイドバーのメニューのうち、その状態で選べる操作を同じ並び順で返す。 */
export const sessionMenu = (
  source: MenuSource,
): Pick<SessionTab, 'menu' | 'menuNote'> => {
  const { actions, note } = archiveMenu(source)

  return {
    menu: [
      source.pinned ? 'unpin' : 'pin',
      ...(ACKNOWLEDGE_ACTIONS[source.state] ?? []),
      ...actions,
    ],
    menuNote: note,
  }
}

/** ほかの端末とつながっているか、作業が残っているために断る文。プロセスが終われば断られなくなる。 */
const LIVE_WORK = /still has live work/

/** アーカイブを断られても、あとでできるようになるか。 */
export const canArchiveLater = (reason: string) => LIVE_WORK.test(reason)

/** アプリ(バージョン 19.9903.1)がアーカイブを断る文と、その理由。 */
const ARCHIVE_HOLDS: readonly (readonly [RegExp, string])[] = [
  [/is still working/, '実行中の'],
  [LIVE_WORK, 'ほかの端末とつながっているか、作業が残っている'],
  [/pinned or in use/, '固定しているか、画面で開いている'],
  [/a command is still running/, 'ターミナルでコマンドを実行している'],
]

/** 操作に失敗したときの知らせ。アプリがアーカイブを断った場合は、代わりの方法も添える。 */
export const failureNotice = (
  action: TabAction,
  title: string,
  reason: string,
) => {
  const hold =
    action === 'archive'
      ? ARCHIVE_HOLDS.find(([pattern]) => pattern.test(reason))?.[1]
      : undefined

  return hold === undefined
    ? `「${title}」の ${ACTION_LABELS[action]} ができなかった: ${reason}`
    : `「${title}」は、${hold}ため、ここではアーカイブできない。サイドバーのメニューからアーカイブできる。`
}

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
