import { atom, read, update } from 'claude-code'
import type { EngineInterface, McpToolResult, Register } from 'claude-code'

import type {
  ProjectList,
  SessionTab,
  SessionTabs,
  TabAction,
} from '../types'
import { linesOf } from './layout'
import { appCallOf, canArchiveLater, failureNotice } from './menu'
import { projectSections, toProjects } from './projects'
import { sessionList } from './session-list'
import { groupSessions, toSessionDetail, toSessions } from './sessions'
import type { ListedSession } from './sessions'

const REFRESH_MS = 5000
const LIST_LIMIT = 50
/** Project の一覧はサーバーへの通信になるため、セッションより間をあけて取得する。 */
const PROJECTS_REFRESH_MS = 60_000
const PANE = 'session-tabs'
const PANE_COLUMNS = 36
const LIST = 'list'
/** ほかの端末との接続が切れたらアーカイブするセッションの記録。どのセッションの MOD でも実行できるよう、セッションをまたいで残す。 */
const RESERVATION_PREFIX = 'archive:'

/** アプリ(バージョン 19.9903.1)が Project の一覧に使う API。公開の仕様はなく、変わることがある。 */
const PROJECTS_URL =
  'https://api.anthropic.com/v1/code/channels?scope=joined&limit=200'
const PROJECTS_HEADERS = {
  'anthropic-version': '2023-06-01',
  'anthropic-beta': 'ccr-triggers-2026-01-30',
}

const view = atom(
  { plugin: 'session-tabs', key: 'view' } as const,
  { sections: [], error: null },
  { shape: 'tabs-7' },
)

const projectList = atom(
  { plugin: 'session-tabs', key: 'projectList' } as const,
  { projects: [], error: null },
)

/** 利用者がパネルを閉じたら、コマンドで開き直すまで自動では開かない。 */
const isDismissed = atom(
  { plugin: 'session-tabs', key: 'isDismissed' } as const,
  false,
)

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

const textOf = ({ content }: McpToolResult) =>
  content.find(block => block.type === 'text')?.text ?? ''

const isOnDesktop = async ($: EngineInterface) =>
  (await $.session.surfaces()).includes('desktop')

const isSame = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b)

const callGetSession = ($: EngineInterface, id: string) =>
  $.mcp.call('ccd_session_mgmt', 'get_session', { session_id: id })

const readReservedIds = async ($: EngineInterface) =>
  (await $.store.keys())
    .filter(key => key.startsWith(RESERVATION_PREFIX))
    .map(key => key.slice(RESERVATION_PREFIX.length))

type Fetched = { tabs: SessionTabs; sessions: readonly ListedSession[] }

const fetchTabs = async ($: EngineInterface): Promise<Fetched> => {
  const failed = (error: string): Fetched => ({
    tabs: { sections: [], error },
    sessions: [],
  })

  try {
    const result = await $.mcp.call('ccd_session_mgmt', 'list_sessions', {
      limit: LIST_LIMIT,
    })
    const text = textOf(result)

    if (result.isError) {
      return failed(text)
    }

    const sessions = toSessions(text)
    const sections = groupSessions(sessions, await readReservedIds($))

    return { tabs: { sections, error: null }, sessions }
  } catch (error) {
    return failed(messageOf(error))
  }
}

/** 一覧を取得して描き直し、取得したセッションを返す。 */
const refresh = async (
  $: EngineInterface,
): Promise<readonly ListedSession[]> => {
  if (!(await isOnDesktop($))) {
    return []
  }

  const { tabs, sessions } = await fetchTabs($)

  if (!isSame(tabs, await read($, view))) {
    await update($, view, () => tabs)
  }

  return sessions
}

/** アプリに操作を頼む。できなければ、その理由を返す。 */
const askApp = async (
  $: EngineInterface,
  id: string,
  action: TabAction,
): Promise<string | null> => {
  try {
    const { server, tool, args } = appCallOf(action, id)
    const result = await $.mcp.call(server, tool, args)

    return result.isError ? textOf(result) : null
  } catch (error) {
    return messageOf(error)
  }
}

const reserveArchive = async (
  $: EngineInterface,
  { id, title }: Pick<SessionTab, 'id' | 'title'>,
) => {
  try {
    const result = await callGetSession($, id)

    if (result.isError) {
      throw new Error(textOf(result))
    }

    const { lastActivityAt = null } = toSessionDetail(textOf(result))
    await $.store.set(`${RESERVATION_PREFIX}${id}`, lastActivityAt)
    $.ui.toast(`「${title}」をパネルから外した。ほかの端末との接続が切れたらアーカイブする`)
  } catch (error) {
    $.ui.toast(`「${title}」を予約できなかった: ${messageOf(error)}`)
  }
}

/** このセッション自身も一覧に出ないため、一覧にないだけでは予約を消さない。 */
const isGone = async ($: EngineInterface, id: string) => {
  const result = await callGetSession($, id)
  const text = textOf(result)

  return result.isError
    ? /not found/.test(text)
    : toSessionDetail(text).isArchived === true
}

/**
 * 予約したセッションのプロセスが終わっていれば、接続が切れたとみてアーカイブする。予約のあとに使われていれば、予約を取り消す。
 * 複数のセッションの MOD が同時に見るので、予約を消せた MOD だけが実行する。
 */
const settleReservation = async (
  $: EngineInterface,
  id: string,
  sessions: readonly ListedSession[],
) => {
  const key = `${RESERVATION_PREFIX}${id}`
  const { value, version } = await $.store.get(key, { isVersioned: true })

  if (version === 0) {
    return
  }

  const listed = sessions.find(({ sessionId }) => sessionId === id)

  if (listed === undefined) {
    if (await isGone($, id)) {
      await $.store.delete(key)
    }

    return
  }

  const { title, live, lastActivityAt = null } = listed
  const isUsed = lastActivityAt !== value

  if (live === true && !isUsed) {
    return
  }

  const { isDeleted } = await $.store.delete(key, { ifVersion: version })

  if (!isDeleted) {
    return
  }

  if (isUsed) {
    $.ui.toast(`「${title}」は使われたので、アーカイブの予約を取り消した`)

    return
  }

  const refusal = await askApp($, id, 'archive')
  $.ui.toast(
    refusal === null
      ? `「${title}」の接続が切れたので、アーカイブした`
      : failureNotice('archive', title, refusal),
  )
}

const refreshAndSettle = async ($: EngineInterface) => {
  const sessions = await refresh($)

  // 一覧を取得できなかったときは、接続が切れたかを判断できない。
  if (sessions.length === 0) {
    return
  }

  for (const id of await readReservedIds($)) {
    await settleReservation($, id, sessions)
  }
}

/** ログイン情報の中身は MOD に渡らない。 */
const fetchProjects = async ($: EngineInterface): Promise<ProjectList> => {
  const authorization = await $.session.authorize()

  if (authorization === null) {
    throw new Error('ログイン情報を使えない')
  }

  const { ok, status, text } = await $.http.fetch(PROJECTS_URL, {
    auth: authorization.handle,
    headers: PROJECTS_HEADERS,
  })

  if (!ok) {
    throw new Error(`HTTP ${status}`)
  }

  return { projects: toProjects(text), error: null }
}

/** 取得に失敗したら、前に取得した一覧を残して理由を添える。 */
const refreshProjects = async ($: EngineInterface) => {
  if (!(await isOnDesktop($))) {
    return
  }

  const shown = await read($, projectList)
  const latest = await fetchProjects($).catch(error => ({
    ...shown,
    error: messageOf(error),
  }))

  if (!isSame(latest, shown)) {
    await update($, projectList, () => latest)
  }
}

/** パネルに出す見出しと行を、上から順に返す。 */
const readSections = async ($: EngineInterface) => [
  ...projectSections((await read($, projectList)).projects),
  ...(await read($, view)).sections,
]

/** 前の回が終わっていなければ、その回を飛ばす関数にする。 */
const skipWhileRunning = (task: () => Promise<void>) => {
  let isRunning = false

  return async () => {
    if (isRunning) {
      return
    }

    isRunning = true
    await task().finally(() => {
      isRunning = false
    })
  }
}

const openPane = ($: EngineInterface) =>
  $.ui.open({ id: PANE, title: 'セッション', columns: PANE_COLUMNS })

/**
 * 利用者の操作なしに開く。開き直すとほかのパネルの前に出るので、開いていれば何もしない。
 * 画面が狭いとパネルは表示されずに待つため、開く方法を知らせる。
 */
const openPaneUnasked = async ($: EngineInterface) => {
  if (!(await isOnDesktop($)) || (await read($, isDismissed))) {
    return
  }

  const panes = await $.ui.panes()

  if (panes.some(pane => pane.id === PANE)) {
    return
  }

  const { isPlaced } = await openPane($)

  if (!isPlaced) {
    $.ui.toast(`/${PANE} でセッションのパネルを開ける`)
  }
}

const openSession = async ($: EngineInterface, tab: SessionTab) => {
  try {
    const { exitCode, stderr } = await $.process.run(['/usr/bin/open', tab.link])

    if (exitCode !== 0) {
      throw new Error(stderr)
    }
  } catch (error) {
    $.ui.toast(`「${tab.title}」を開けなかった: ${messageOf(error)}`)
  }
}

/** アプリの ⌘. と同じく、サイドパネルを隠す。タブは閉じない。 */
const hidePanel = async ($: EngineInterface) => {
  try {
    const result = await $.mcp.call('ccd_view', 'close_pane', { pane: 'all' })

    if (result.isError) {
      throw new Error(textOf(result))
    }
  } catch (error) {
    $.ui.toast(`パネルを隠せなかった: ${messageOf(error)}`)
  }
}

/**
 * 行のメニューで選ばれた操作を実行する。アーカイブできるかは、アプリが判定する。
 * ほかの端末とつながっているために断られたら、接続が切れたときのアーカイブを予約する。
 */
const runAction = async (
  $: EngineInterface,
  tab: SessionTab,
  action: TabAction,
) => {
  const refusal = await askApp($, tab.id, action)

  if (refusal !== null && action === 'archive' && canArchiveLater(refusal)) {
    await reserveArchive($, tab)
  } else if (refusal !== null) {
    $.ui.toast(failureNotice(action, tab.title, refusal))
  }

  await refresh($)
}

const answerRequest = async ($: EngineInterface, data: unknown) => {
  const request = data as Partial<
    Record<'open' | 'hidePanel' | 'action' | 'id', unknown>
  > | null

  if (request?.hidePanel === true) {
    await hidePanel($)

    return
  }

  const tabs = (await readSections($)).flatMap(section => section.tabs)
  const opened = tabs.find(({ id }) => id === request?.open)

  if (opened !== undefined) {
    await openSession($, opened)

    return
  }

  const target = tabs.find(({ id }) => id === request?.id)
  const action = target?.menu.find(item => item === request?.action)

  if (target !== undefined && action !== undefined) {
    await runAction($, target, action)
  }
}

export const register: Register = on => {
  let canUseClient = true

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const refreshOnce = skipWhileRunning(() => refreshAndSettle($))
    const refreshProjectsOnce = skipWhileRunning(() => refreshProjects($))
    await $.command.register({
      name: PANE,
      description: 'Project とほかのセッションへ移るパネルを開く',
    })
    void openPaneUnasked($)
    void refreshOnce()
    void refreshProjectsOnce()
    $.clock.every(REFRESH_MS, refreshOnce)
    $.clock.every(PROJECTS_REFRESH_MS, refreshProjectsOnce)

    return started
  })

  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    const attached = await next(e)
    void openPaneUnasked($)
    void refreshProjects($)

    return attached
  })

  on('command.run', { command: PANE }, async $ => {
    await update($, isDismissed, () => false)
    await openPane($)

    return { text: 'セッションのパネルを開いた。' }
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)

    if (e.origin.kind === 'person') {
      await update($, isDismissed, () => true)
    }

    return closed
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    // 移動はこのMac上のアプリを開く操作なので、スマホやターミナルには出さない。
    if (e.surface !== 'desktop') {
      const { Text } = $.ui.resolve(e)

      return <Text dimColor>デスクトップアプリで使えます</Text>
    }

    const { error } = await read($, view)
    const { error: projectsError } = await read($, projectList)
    const sections = await readSections($)
    const elements = $.ui.resolve(e)
    const { Box, Client, Text } = elements

    if (error !== null) {
      return <Text dimColor>セッション一覧を取得できない: {error}</Text>
    }

    const notice = projectsError !== null && (
      <Text dimColor>Project を取得できない: {projectsError}</Text>
    )

    if (sections.length === 0) {
      return notice || <Text dimColor>ほかのセッションはない</Text>
    }

    const list = canUseClient ? (
      <Client
        key={LIST}
        module="./interactive-list.tsx"
        props={{ sections }}
        width="100%"
      />
    ) : (
      sessionList({
        elements,
        lines: linesOf(sections),
        onOpen: tab => openSession($, tab),
      })
    )

    return (
      <Box flexDirection="column">
        {list}
        {notice}
      </Box>
    )
  })

  on('ui.message', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await answerRequest($, e.data)

    return {}
  })

  // 長押しとキー操作のできる一覧を描けない画面では、押して移るだけの一覧に戻す。エンジンがこのあと描き直す。
  on('ui.fault', { component: 'Pane', requestId: PANE }, (_, e, next) => {
    canUseClient = false

    return next(e)
  })
}
