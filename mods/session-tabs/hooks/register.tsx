import { atom, read, update } from 'claude-code'
import type { EngineInterface, McpToolResult, Register } from 'claude-code'

import type { SessionTab, SessionTabs } from '../types'
import {
  addProject,
  parseCommand,
  projectSections,
  toProjects,
} from './projects'
import type { Project } from './projects'
import { sessionList } from './session-list'
import { groupSessions } from './sessions'

const REFRESH_MS = 5000
const LIST_LIMIT = 50
const PANE = 'session-tabs'
const PANE_COLUMNS = 36
const LIST = 'list'
const PROJECTS_KEY = 'projects'

const USAGE = [
  '使い方',
  `/${PANE} … パネルを開く`,
  `/${PANE} add <Project のリンク> <名前> … Project を登録する`,
  `/${PANE} remove <名前> … 登録を消す`,
].join('\n')

const view = atom(
  { plugin: 'session-tabs', key: 'view' } as const,
  { sections: [], error: null },
  { shape: 'tabs-2' },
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

/** 登録した Project は、すべてのセッションで共有する。 */
const loadProjects = async ($: EngineInterface) =>
  toProjects(await $.store.get(PROJECTS_KEY))

const saveProjects = async (
  $: EngineInterface,
  projects: readonly Project[],
) => {
  await $.store.set(PROJECTS_KEY, projects)
  await refresh($)
}

const fetchTabs = async ($: EngineInterface): Promise<SessionTabs> => {
  try {
    const result = await $.mcp.call('ccd_session_mgmt', 'list_sessions', {
      limit: LIST_LIMIT,
    })
    const text = textOf(result)

    return result.isError
      ? { sections: [], error: text }
      : {
          sections: [
            ...projectSections(await loadProjects($)),
            ...groupSessions(text),
          ],
          error: null,
        }
  } catch (error) {
    return { sections: [], error: messageOf(error) }
  }
}

const refresh = async ($: EngineInterface) => {
  const surfaces = await $.session.surfaces()

  if (!surfaces.includes('desktop')) {
    return
  }

  const latest = await fetchTabs($)
  const shown = await read($, view)

  if (JSON.stringify(latest) !== JSON.stringify(shown)) {
    await update($, view, () => latest)
  }
}

const openPane = ($: EngineInterface) =>
  $.ui.open({ id: PANE, title: 'セッション', columns: PANE_COLUMNS })

/**
 * 利用者の操作なしに開く。開き直すとほかのパネルの前に出るので、開いていれば何もしない。
 * 画面が狭いとパネルは表示されずに待つため、開く方法を知らせる。
 */
const openPaneUnasked = async ($: EngineInterface) => {
  const surfaces = await $.session.surfaces()

  if (!surfaces.includes('desktop') || (await read($, isDismissed))) {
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

const answerRequest = async ($: EngineInterface, data: unknown) => {
  const request = data as Partial<Record<'open' | 'hidePanel', unknown>> | null

  if (request?.hidePanel === true) {
    await hidePanel($)

    return
  }

  const { sections } = await read($, view)
  const tab = sections
    .flatMap(section => section.tabs)
    .find(({ id }) => id === request?.open)

  if (tab !== undefined) {
    await openSession($, tab)
  }
}

const runCommand = async ($: EngineInterface, args: string) => {
  const command = parseCommand(args)

  if (command.kind === 'open') {
    await update($, isDismissed, () => false)
    await openPane($)

    return 'セッションのパネルを開いた。'
  }

  if (command.kind === 'add') {
    const { project } = command
    await saveProjects($, addProject(await loadProjects($), project))

    return `「${project.name}」を登録した。`
  }

  if (command.kind === 'remove') {
    const projects = await loadProjects($)
    const kept = projects.filter(({ name }) => name !== command.name)

    if (kept.length === projects.length) {
      return `「${command.name}」という名前の Project は登録されていない。`
    }

    await saveProjects($, kept)

    return `「${command.name}」の登録を消した。`
  }

  return USAGE
}

export const register: Register = on => {
  let canUseKeys = true

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    let isRefreshing = false

    const refreshOnce = async () => {
      if (isRefreshing) {
        return
      }

      isRefreshing = true
      await refresh($).finally(() => {
        isRefreshing = false
      })
    }

    await $.command.register({
      name: PANE,
      description: 'ほかのセッションへ移るパネルを開く。Project の登録もできる',
      argumentHint: '[add <リンク> <名前> | remove <名前>]',
    })
    void openPaneUnasked($)
    void refreshOnce()
    $.clock.every(REFRESH_MS, refreshOnce)

    return started
  })

  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    const attached = await next(e)
    void openPaneUnasked($)

    return attached
  })

  on('command.run', { command: PANE }, async ($, e) => ({
    text: await runCommand($, e.args),
  }))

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

    const { sections, error } = await read($, view)
    const elements = $.ui.resolve(e)
    const { Client, Text } = elements

    if (error !== null) {
      return <Text dimColor>セッション一覧を取得できない: {error}</Text>
    }

    if (sections.length === 0) {
      return <Text dimColor>ほかのセッションはない</Text>
    }

    return canUseKeys ? (
      <Client
        key={LIST}
        module="./keyboard-list.tsx"
        props={{ sections }}
        width="100%"
      />
    ) : (
      sessionList({ elements, sections, onOpen: tab => openSession($, tab) })
    )
  })

  on('ui.message', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await answerRequest($, e.data)

    return {}
  })

  // キー操作つきの一覧を描けない画面では、押して移る一覧に戻す。エンジンがこのあと描き直す。
  on('ui.fault', { component: 'Pane', requestId: PANE }, (_, e, next) => {
    canUseKeys = false

    return next(e)
  })
}
