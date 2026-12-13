import { atom, read, update } from 'claude-code'
import type { EngineInterface, McpToolResult, Register } from 'claude-code'

import type {
  ProjectList,
  SessionTab,
  SessionTabs,
  TabAction,
} from '../types'
import { linesOf } from './layout'
import { ACTION_LABELS, appCallOf } from './menu'
import { projectSections, toProjects } from './projects'
import { sessionList } from './session-list'
import { groupSessions } from './sessions'

const REFRESH_MS = 5000
const LIST_LIMIT = 50
/** Project の一覧はサーバーへの通信になるため、セッションより間をあけて取得する。 */
const PROJECTS_REFRESH_MS = 60_000
const PANE = 'session-tabs'
const PANE_COLUMNS = 36
const LIST = 'list'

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
  { shape: 'tabs-4' },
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

const fetchTabs = async ($: EngineInterface): Promise<SessionTabs> => {
  try {
    const result = await $.mcp.call('ccd_session_mgmt', 'list_sessions', {
      limit: LIST_LIMIT,
    })
    const text = textOf(result)

    return result.isError
      ? { sections: [], error: text }
      : { sections: groupSessions(text), error: null }
  } catch (error) {
    return { sections: [], error: messageOf(error) }
  }
}

const refresh = async ($: EngineInterface) => {
  if (!(await isOnDesktop($))) {
    return
  }

  const latest = await fetchTabs($)

  if (!isSame(latest, await read($, view))) {
    await update($, view, () => latest)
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

/** 行のメニューで選ばれた操作を実行する。実行中や固定中でアーカイブできない理由は、アプリが返す。 */
const runAction = async (
  $: EngineInterface,
  { id, title }: SessionTab,
  action: TabAction,
) => {
  try {
    const { server, tool, args } = appCallOf(action, id)
    const result = await $.mcp.call(server, tool, args)

    if (result.isError) {
      throw new Error(textOf(result))
    }
  } catch (error) {
    $.ui.toast(
      `「${title}」の ${ACTION_LABELS[action]} ができなかった: ${messageOf(error)}`,
    )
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
    const refreshOnce = skipWhileRunning(() => refresh($))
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
