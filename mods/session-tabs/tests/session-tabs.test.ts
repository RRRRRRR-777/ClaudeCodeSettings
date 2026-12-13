import { expect, mock, test } from 'claude-code/testing'
import type { Engine, Mounted } from 'claude-code/testing'
import type {
  On,
  RenderSurface,
  SessionAuthorization,
  UiOpenResult,
} from 'claude-code'

const REFRESH_MS = 5000
const PROJECTS_REFRESH_MS = 60_000

const PANE = {
  plugin: 'session-tabs',
  component: 'Pane',
  requestId: 'session-tabs',
  props: {
    title: 'セッション',
    isFocused: false,
    bodyColumns: 36,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const session = (id: string, fields: Record<string, unknown> = {}) => ({
  sessionId: id,
  title: id,
  link: `claude://claude.ai/epitaxy/${id}`,
  state: 'idle',
  ...fields,
})

const answer = (text: string, isError = false) => ({
  value: { content: [{ type: 'text', text }], isError },
})

/** アプリ側の代わりに一覧を返し、MODを開始する。開いたパネルのid、通知の文、アプリの呼び出しを記録して返す。 */
const start = async (
  $: Engine,
  on: On,
  list: () => ReturnType<typeof answer> = () => answer('[]'),
  {
    surfaces = ['desktop'],
    placed = { isPlaced: true },
    authorization = null,
    stored = {},
  }: {
    surfaces?: readonly RenderSurface[]
    placed?: UiOpenResult
    authorization?: SessionAuthorization
    stored?: Readonly<Record<string, unknown>>
  } = {},
) => {
  const clock = mock.clock(on)
  mock.store(on, stored)
  const opened: string[] = []
  const toasts: string[] = []
  const calls: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: surfaces }))
  on('session.authorize', () => ({ value: authorization }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: placed }
  })
  on('ui.panes', () => ({
    value: opened.map(id => ({
      id,
      title: id,
      isShown: true,
      isFocused: false,
      isPlaced: placed.isPlaced,
    })),
  }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('mcp.call', (_, e) => {
    calls.push(`${e.server} ${e.tool} ${JSON.stringify(e.args)}`)

    return e.tool === 'list_sessions' ? list() : answer('')
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: true })
  await clock.settle()

  return { clock, opened, toasts, calls }
}

const LIST = { in: 'list' } as const

type PaneUi = Mounted<'desktop', 'Pane'>

const ROW_PREFIX = 'row-'
const ACTION_PREFIX = 'action-'
const LONG_PRESS_MS = 500

/** 一覧の行の id を、上から順に返す。 */
const rowIds = async ($: Engine) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const boxes = await ui.findAll({ type: 'Box', ...LIST })
  await ui.unmount()

  return boxes
    .map(({ key = '' }) => key)
    .filter(key => key.startsWith(ROW_PREFIX))
    .map(key => key.slice(ROW_PREFIX.length))
}

/** 開いているメニューの項目を、上から順に返す。 */
const menuTexts = async (ui: PaneUi) => {
  const boxes = await ui.findAll({ type: 'Box', ...LIST })

  return boxes
    .filter(({ key }) => key?.startsWith(ACTION_PREFIX))
    .map(({ text }) => text)
}

/** 描かれた行の高さを上から足して、その行の中央を指すポインターの位置を返す。 */
const pointAt = async (ui: PaneUi, key: string) => {
  let top = 0

  for (const box of await ui.findAll({ type: 'Box', ...LIST })) {
    const { height } = box.props as { height?: unknown }

    if (typeof height !== 'number') {
      continue
    }

    if (box.key === key) {
      const y = top + height / 2

      return { x: 3, y: Math.floor(y), fine: { x: 3, y }, ...LIST }
    }

    top += height
  }

  throw new Error(`${key} が描かれていない`)
}

const rowPoint = (ui: PaneUi, id: string) => pointAt(ui, `${ROW_PREFIX}${id}`)

const click = async (ui: PaneUi, id: string) => {
  const point = await rowPoint(ui, id)
  await ui.pointer({ ...point, type: 'down', button: 'left' })
  await ui.pointer({ ...point, type: 'up', button: 'left' })
}

/** 開いているメニューの項目を、ゆっくり押して離す。 */
const choose = async (ui: PaneUi, action: string) => {
  const point = await pointAt(ui, `${ACTION_PREFIX}${action}`)
  await ui.pointer({ ...point, type: 'down', button: 'left' })
  await ui.advance(LONG_PRESS_MS)
  await ui.pointer({ ...point, type: 'up', button: 'left' })
}

const longPress = async (ui: PaneUi, id: string) => {
  const point = await rowPoint(ui, id)
  await ui.pointer({ ...point, type: 'down', button: 'left' })
  await ui.advance(LONG_PRESS_MS)
  await ui.pointer({ ...point, type: 'up', button: 'left' })
}

/** 見出しと行の文字を、上から順に返す。 */
const listTexts = async ($: Engine) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const texts = await ui.findAll({ type: 'Text', ...LIST })
  await ui.unmount()

  return texts.map(({ text }) => text)
}

/** 行の印の説明文を返す。 */
const iconAlt = async (
  ui: Pick<Mounted, 'find'>,
  id: string,
  place: { in?: string } = {},
) => {
  const row = await ui.find({ key: `row-${id}`, ...place })

  return /"alt":"([^"]+)"/.exec(JSON.stringify(row))?.[1]
}

/** 開いたリンクを記録する。 */
const recordOpened = (on: On) => {
  const opened: string[] = []
  on('process.run', (_, e) => {
    opened.push(e.argv.join(' '))

    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  return opened
}

const openCommand = (id: string) =>
  `/usr/bin/open claude://claude.ai/epitaxy/${id}`

test('サイドバーと同じ見出しと並び順に分け、空の見出しは出さない', async ($, on) => {
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('unread', { state: 'unread' }),
        session('working', { state: 'working', prState: 'OPEN' }),
        session('merged', { prState: 'MERGED' }),
        session('reviewing', { prState: 'OPEN' }),
        session('failed', { state: 'failed' }),
        session('waiting', { state: 'needs_input', prState: 'OPEN' }),
      ]),
    ),
  )

  expect(await listTexts($)).toEqual([
    'Needs input',
    'failed',
    'waiting',
    'Ready for review',
    'reviewing',
    'Working',
    'working',
    'Idle',
    'unread',
    'merged',
  ])
})

test('固定したセッションは、状態に関係なく Pinned にだけ出す', async ($, on) => {
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('a'),
        session('pinned', { state: 'needs_input', pinned: true }),
      ]),
    ),
  )

  expect(await listTexts($)).toEqual(['Pinned', 'pinned', 'Idle', 'a'])
})

test('20件を超えたら Idle の古い順に減らし、ほかの見出しは減らさない', async ($, on) => {
  const idle = Array.from({ length: 21 }, (_, index) => `idle${index}`)
  await start($, on, () =>
    answer(
      JSON.stringify([
        ...idle.map(id => session(id)),
        session('waiting', { state: 'needs_input' }),
        session('pinned', { pinned: true }),
      ]),
    ),
  )

  expect(await rowIds($)).toEqual(['pinned', 'waiting', ...idle.slice(0, 18)])
})

test('固定や入力待ちだけで20件を超えても、すべて出す', async ($, on) => {
  const waiting = Array.from({ length: 21 }, (_, index) => `w${index}`)
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('idle'),
        ...waiting.map(id => session(id, { state: 'needs_input' })),
      ]),
    ),
  )

  expect(await rowIds($)).toEqual(waiting)
})

test('サイドチャットは並べない', async ($, on) => {
  await start($, on, () =>
    answer(JSON.stringify([session('a'), session('side', { sideChat: true })])),
  )

  expect(await rowIds($)).toEqual(['a'])
})

test('押すと、そのセッションのリンクを開く', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await click(ui, 'b')
  await ui.unmount()

  expect(opened).toEqual([openCommand('b')])
})

test('下キーで見出しをまたいで進み、Enterで選んだセッションを開く', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('a'),
        session('b'),
        session('waiting', { state: 'needs_input' }),
      ]),
    ),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.key({ key: 'down', ...LIST })
  await ui.key({ key: 'down', ...LIST })
  await ui.key({ key: 'return', ...LIST })
  await ui.unmount()

  expect(opened).toEqual([openCommand('a')])
})

test('上キーで戻り、両端では止まる', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const key of ['down', 'down', 'down', 'return']) {
    await ui.key({ key, ...LIST })
  }
  for (const key of ['down', 'down', 'up', 'up', 'return']) {
    await ui.key({ key, ...LIST })
  }
  await ui.unmount()

  expect(opened).toEqual([openCommand('b'), openCommand('a')])
})

test('選んだ行だけに背景色を付ける', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const highlighted = async () => {
    const boxes = await ui.findAll({ type: 'Box', ...LIST })

    return boxes
      .filter(({ props }) => 'backgroundColor' in props)
      .map(box => box.key)
  }
  expect(await highlighted()).toEqual([])

  await ui.key({ key: 'down', ...LIST })
  expect(await highlighted()).toEqual(['row-a'])
  await ui.unmount()
})

test('選んでいないときのEnterと、修飾キーつきの上下キーでは何もしない', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.key({ key: 'return', ...LIST })
  await ui.key({ key: 'down', meta: true, ...LIST })
  await ui.key({ key: 'return', ...LIST })
  await ui.unmount()

  expect(opened).toEqual([])
})

test('一覧が並び変わっても、選んだセッションを保つ', async ($, on) => {
  const opened = recordOpened(on)
  let list = [session('a'), session('b')]
  const { clock } = await start($, on, () => answer(JSON.stringify(list)))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.key({ key: 'down', ...LIST })
  list = [session('new'), session('b'), session('a')]
  await clock.advance(REFRESH_MS)
  await ui.key({ key: 'return', ...LIST })
  await ui.unmount()

  expect(opened).toEqual([openCommand('a')])
})

test('一覧にないidを開く依頼は無視する', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const data of [{ open: 'file:///etc/hosts' }, null, 'a']) {
    await ui.post(data, LIST)
  }
  await ui.unmount()

  expect(opened).toEqual([])
})

test('一覧にフォーカスがあるときの ⌘. は、サイドパネルを隠す', async ($, on) => {
  const { calls } = await start($, on, () =>
    answer(JSON.stringify([session('a')])),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.key({ key: '.', ...LIST })
  expect(calls).not.toContain('ccd_view close_pane {"pane":"all"}')

  await ui.key({ key: '.', meta: true, ...LIST })
  await ui.unmount()

  expect(calls).toContain('ccd_view close_pane {"pane":"all"}')
})

test('キー操作つきの一覧を描けないときは、押して移る一覧に戻す', async ($, on) => {
  const opened = recordOpened(on)
  const tooLongToDraw = 'x'.repeat(99_000)
  let title = tooLongToDraw
  on('ui.fault', () => ({}))
  const { clock } = await start($, on, () =>
    answer(JSON.stringify([session('a', { title })])),
  )
  await expect($.ui.mount({ ...PANE, surface: 'desktop' })).rejects.toThrow()
  title = 'a'
  await clock.advance(REFRESH_MS)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  expect(await iconAlt(ui, 'a')).toBe('待機中')
  await ui.press({ key: 'a' })
  await ui.unmount()

  expect(opened).toEqual([openCommand('a')])
})

test('アプリのリンクでないセッションは並べない', async ($, on) => {
  await start($, on, () =>
    answer(
      JSON.stringify([session('a', { link: 'file:///etc/hosts' }), session('b')]),
    ),
  )

  expect(await rowIds($)).toEqual(['b'])
})

test('状態が変わると、次の更新で表示が変わる', async ($, on) => {
  let state = 'working'
  const { clock } = await start($, on, () =>
    answer(JSON.stringify([session('a', { state })])),
  )
  state = 'unread'
  await clock.advance(REFRESH_MS)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await iconAlt(ui, 'a', LIST)).toBe('未読')
  await ui.unmount()
})

test('状態ごとに、その状態の印を出す', async ($, on) => {
  const altByState = {
    needs_input: '入力待ち',
    working: '実行中',
    unread: '未読',
    failed: 'エラー',
    idle: '待機中',
  }
  const states = Object.keys(altByState)
  await start($, on, () =>
    answer(JSON.stringify(states.map(state => session(state, { state })))),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const [state, alt] of Object.entries(altByState)) {
    expect(await iconAlt(ui, state, LIST)).toBe(alt)
  }
  await ui.unmount()
})

test('Client の中に Button を置かない。Button の上で押した位置が、一覧に届かないため', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  expect(await menuTexts(ui)).toContain('Archive')
  expect(await ui.findAll({ type: 'Button', ...LIST })).toEqual([])
  await ui.unmount()
})

test('メニューの項目を押したまま外へ動かすと、選ばない', async ($, on) => {
  const { calls } = await start($, on, () =>
    answer(JSON.stringify([session('a')])),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  calls.length = 0
  const pin = await pointAt(ui, 'action-pin')
  const archive = await pointAt(ui, 'action-archive')
  await ui.pointer({ ...archive, type: 'down', button: 'left' })
  await ui.pointer({ ...pin, type: 'move' })
  await ui.pointer({ ...pin, type: 'up', button: 'left' })
  expect(calls).toEqual([])
  expect(await menuTexts(ui)).toContain('Archive')
  await ui.unmount()
})

test('長押しすると、サイドバーと同じメニューを出し、離しても移らない', async ($, on) => {
  const opened = recordOpened(on)
  const menus = {
    idle: ['Pin', 'Mark as unread', 'Archive'],
    unread: ['Pin', 'Mark as read', 'Archive'],
    needs_input: ['Pin', 'Mark as completed', 'Archive'],
    failed: ['Pin', 'Mark as completed', 'Archive'],
    working: ['Pin'],
  }
  await start($, on, () =>
    answer(
      JSON.stringify([
        ...Object.keys(menus).map(state => session(state, { state })),
        session('pinned', { pinned: true }),
      ]),
    ),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const [id, labels] of Object.entries({
    ...menus,
    pinned: ['Unpin', 'Mark as unread'],
  })) {
    await longPress(ui, id)
    expect(await menuTexts(ui)).toEqual(labels)
  }
  await ui.unmount()

  expect(opened).toEqual([])
})

test('右クリックと control クリックでも、メニューを開く', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))

  for (const press of [
    { button: 'right' },
    { button: 'left', ctrl: true },
  ] as const) {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const point = await rowPoint(ui, 'a')
    await ui.pointer({ ...point, ...press, type: 'down' })
    await ui.pointer({ ...point, ...press, type: 'up' })
    expect((await menuTexts(ui)).length).toBe(3)
    await ui.unmount()
  }
})

test('メニューの下の行も、押した位置の行として扱う', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  await longPress(ui, 'b')
  const keys = (await ui.findAll({ type: 'Box', ...LIST })).map(({ key }) => key)
  expect(keys.indexOf('action-archive')).toBeGreaterThan(keys.indexOf('row-b'))
  await ui.unmount()
})

test('メニューが開いているときに一覧を押すと、移らずに閉じる', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  await click(ui, 'b')
  expect(await menuTexts(ui)).toEqual([])
  expect(opened).toEqual([])

  await click(ui, 'b')
  await ui.unmount()
  expect(opened).toEqual([openCommand('b')])
})

test('押したまま別の行へ動かすと、移りもメニューも起こさない', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const [from, to] = [await rowPoint(ui, 'a'), await rowPoint(ui, 'b')]
  await ui.pointer({ ...from, type: 'down', button: 'left' })
  await ui.pointer({ ...to, type: 'move', button: 'left' })
  await ui.advance(LONG_PRESS_MS)
  expect(await menuTexts(ui)).toEqual([])

  await ui.pointer({ ...to, type: 'up', button: 'left' })
  await ui.unmount()
  expect(opened).toEqual([])
})

test('見出しを押しても、何も起こさない', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const point = await pointAt(ui, 'heading-Idle')
  await ui.pointer({ ...point, type: 'down', button: 'left' })
  await ui.pointer({ ...point, type: 'up', button: 'left' })
  await ui.pointer({ ...point, type: 'down', button: 'right' })
  expect(await menuTexts(ui)).toEqual([])
  await ui.unmount()

  expect(opened).toEqual([])
})

/** メニューの最後の案内を返す。 */
const menuNote = async (ui: PaneUi) =>
  (await ui.find({ type: 'Text', text: /^Archive は/, ...LIST }))
    ?.text

test('実行中と固定中のセッションでは、Archive の代わりに案内を出す', async ($, on) => {
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('working', { state: 'working' }),
        session('pinned', { pinned: true }),
        session('idle'),
      ]),
    ),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const [id, note] of [
    ['working', 'Archive は実行が終わってから'],
    ['pinned', 'Archive は Unpin してから'],
    ['idle', undefined],
  ] as const) {
    await longPress(ui, id)
    expect(await menuNote(ui)).toBe(note)
  }
  await ui.unmount()
})

const USED_AT = '2026-01-01T00:00:00.000Z'

/** ほかの端末から始めて動いているセッション「a」のある MOD を開始する。 */
const startWithRemote = async (
  $: Engine,
  on: On,
  stored: Readonly<Record<string, unknown>> = {},
) => {
  const fields: Record<string, unknown> = { live: true, lastActivityAt: USED_AT }
  const detail: { text: string; isError: boolean } = {
    text: JSON.stringify({ lastActivityAt: USED_AT }),
    isError: false,
  }
  const listed = [session('a', fields), session('b')]
  const archived: unknown[] = []
  on('mcp.call', { tool: 'get_session' }, () =>
    answer(detail.text, detail.isError),
  )
  on('mcp.call', { tool: 'archive_session' }, (_, e) => {
    if (fields.live === true) {
      return answer('it still has live work (a Remote Control client)', true)
    }

    archived.push(e.args)

    return answer('')
  })
  const started = await start(
    $,
    on,
    () =>
      answer(
        JSON.stringify(
          listed.map(item =>
            item.sessionId === 'a' ? { ...item, ...fields } : item,
          ),
        ),
      ),
    { stored },
  )

  return { ...started, fields, detail, listed, archived }
}

const chooseForA = async ($: Engine, action: string) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  await choose(ui, action)
  await ui.unmount()
}

const menuOfA = async ($: Engine) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  const menu = [...(await menuTexts(ui)), await menuNote(ui)]
  await ui.unmount()

  return menu
}

test('つながっていて断られたら、すぐ一覧から外し、接続が切れたときに一度だけアーカイブする', async ($, on) => {
  const { clock, fields, archived, toasts } = await startWithRemote($, on)

  await chooseForA($, 'archive')
  expect(await rowIds($)).toEqual(['b'])
  await clock.advance(REFRESH_MS)
  expect(archived).toEqual([])

  fields.live = false
  await clock.advance(REFRESH_MS)
  await clock.advance(REFRESH_MS)
  expect(archived).toEqual([{ session_id: 'a' }])
  expect(toasts).toEqual([
    '「a」をパネルから外した。ほかの端末との接続が切れたらアーカイブする',
    '「a」の接続が切れたので、アーカイブした',
  ])
})

test('予約のあとに使われたら、アーカイブせずに一覧へ戻す', async ($, on) => {
  const { clock, fields, archived, toasts } = await startWithRemote($, on)

  await chooseForA($, 'archive')
  fields.live = false
  fields.lastActivityAt = '2026-01-02T00:00:00.000Z'
  await clock.advance(REFRESH_MS)
  await clock.advance(REFRESH_MS)

  expect(archived).toEqual([])
  expect(toasts.at(-1)).toBe(
    '「a」は使われたので、アーカイブの予約を取り消した',
  )
  expect(await rowIds($)).toEqual(['a', 'b'])
})

test('ほかのセッションで残した予約も、接続が切れていれば実行する', async ($, on) => {
  const { clock, fields, archived } = await startWithRemote($, on, {
    'archive:a': USED_AT,
  })
  expect(archived).toEqual([])

  fields.live = false
  await clock.advance(REFRESH_MS)

  expect(archived).toEqual([{ session_id: 'a' }])
})

test('予約の実行を断られたら、理由を知らせて予約を消す', async ($, on) => {
  on('mcp.call', { tool: 'archive_session' }, () =>
    answer('it still has live work (a background task)', true),
  )
  const { clock, toasts } = await start(
    $,
    on,
    () => answer(JSON.stringify([session('a', { lastActivityAt: USED_AT })])),
    { stored: { 'archive:a': USED_AT } },
  )

  expect(toasts).toEqual([
    '「a」は、ほかの端末とつながっているか、作業が残っているため、ここではアーカイブできない。サイドバーのメニューからアーカイブできる。',
  ])
  await clock.advance(REFRESH_MS)
  expect(await menuOfA($)).toContain('Archive')
  expect(toasts.length).toBe(1)
})

test('一覧にない予約は、アーカイブ済みか見つからないときだけ消す', async ($, on) => {
  const { clock, detail, listed } = await startWithRemote($, on, {
    'archive:a': USED_AT,
  })
  const [a] = listed.splice(0, 1)
  const isKept = async () => {
    await clock.advance(REFRESH_MS)
    listed.unshift(a!)
    await clock.advance(REFRESH_MS)
    const rows = await rowIds($)
    listed.shift()
    await clock.advance(REFRESH_MS)

    return !rows.includes('a')
  }

  expect(await isKept()).toBe(true)
  detail.text = 'temporarily unavailable'
  detail.isError = true
  expect(await isKept()).toBe(true)
  detail.text = 'Session a not found.'
  expect(await isKept()).toBe(false)

  detail.text = JSON.stringify({ lastActivityAt: USED_AT })
  detail.isError = false
  listed.unshift(a!)
  await clock.advance(REFRESH_MS)
  await chooseForA($, 'archive')
  listed.shift()
  detail.text = JSON.stringify({ isArchived: true })
  expect(await isKept()).toBe(false)
})

test('予約に失敗したら、理由を知らせて予約しない', async ($, on) => {
  const { detail, toasts } = await startWithRemote($, on)
  detail.text = 'unavailable'
  detail.isError = true

  await chooseForA($, 'archive')

  expect(toasts).toEqual(['「a」を予約できなかった: unavailable'])
  expect(await menuOfA($)).toContain('Archive')
})

test('メニューで選んだ操作をアプリに頼み、一覧を取り直してメニューを閉じる', async ($, on) => {
  const cases = [
    ['idle', 'pin', 'ccd_sidebar set_pinned {"session_id":"a","pinned":true}'],
    ['idle', 'markUnread', 'ccd_sidebar set_unread {"session_id":"a","unread":true}'],
    ['unread', 'markRead', 'ccd_sidebar set_unread {"session_id":"a","unread":false}'],
    ['failed', 'complete', 'ccd_sidebar mark_completed {"session_id":"a"}'],
    ['idle', 'archive', 'ccd_session_mgmt archive_session {"session_id":"a"}'],
  ] as const
  let fields: Record<string, unknown> = {}
  const { calls, clock } = await start($, on, () =>
    answer(JSON.stringify([session('a', fields)])),
  )

  for (const [state, action, expected] of cases) {
    fields = { state }
    await clock.advance(REFRESH_MS)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await longPress(ui, 'a')
    calls.length = 0
    await choose(ui, action)
    expect(calls[0]).toBe(expected)
    expect(calls[1]).toContain('list_sessions')
    expect(await menuTexts(ui)).toEqual([])
    await ui.unmount()
  }

  fields = { pinned: true }
  await clock.advance(REFRESH_MS)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'a')
  await choose(ui, 'unpin')
  await ui.unmount()
  expect(calls).toContain(
    'ccd_sidebar set_pinned {"session_id":"a","pinned":false}',
  )
})

test('アプリがアーカイブを断ったら、理由とサイドバーでできることを知らせる', async ($, on) => {
  const reasons = {
    'it is still working (a turn in progress)': '実行中の',
    'the app is keeping it for the user (pinned or in use)':
      '固定しているか、画面で開いている',
    'a command is still running in its Terminal':
      'ターミナルでコマンドを実行している',
  }
  let refused = ''
  on('mcp.call', { tool: 'archive_session' }, () =>
    answer(`Session a was not archived: ${refused}. Ask the user.`, true),
  )
  const { toasts } = await start($, on, () =>
    answer(JSON.stringify([session('a')])),
  )

  for (const [text, reason] of Object.entries(reasons)) {
    refused = text
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await longPress(ui, 'a')
    await choose(ui, 'archive')
    await ui.unmount()

    expect(toasts.at(-1)).toBe(
      `「a」は、${reason}ため、ここではアーカイブできない。サイドバーのメニューからアーカイブできる。`,
    )
  }
})

test('知らない理由とアーカイブ以外の失敗は、アプリの文のまま知らせる', async ($, on) => {
  const refused = 'Session a no longer exists.'
  on('mcp.call', { tool: 'archive_session' }, () => answer(refused, true))
  on('mcp.call', { tool: 'set_pinned' }, () =>
    answer('it is still working', true),
  )
  const { toasts } = await start($, on, () =>
    answer(JSON.stringify([session('a')])),
  )

  for (const action of ['archive', 'pin']) {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await longPress(ui, 'a')
    await choose(ui, action)
    await ui.unmount()
  }

  expect(toasts).toEqual([
    `「a」の Archive ができなかった: ${refused}`,
    '「a」の Pin ができなかった: it is still working',
  ])
})

test('メニューにない操作と、一覧にないセッションの操作は無視する', async ($, on) => {
  const { calls } = await start($, on, () =>
    answer(JSON.stringify([session('a')])),
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  calls.length = 0
  for (const data of [
    { action: 'delete', id: 'a' },
    { action: 'unpin', id: 'a' },
    { action: 'archive', id: 'unknown' },
  ]) {
    await ui.post(data, LIST)
  }
  await ui.unmount()

  expect(calls).toEqual([])
})

const project = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  name: id,
  archived_at: null,
  ...fields,
})

type ProjectsAnswer = { status: number; text: string }

const projectsAnswer = (...projects: unknown[]): ProjectsAnswer => ({
  status: 200,
  text: JSON.stringify({ data: projects }),
})

const SIGNED_IN = { authorization: { handle: 'h', kind: 'bearer' } } as const

/** サーバーの代わりに Project の一覧を返す。送った依頼を記録して返す。 */
const serveProjects = (on: On, list: () => ProjectsAnswer) => {
  const requests: { url: string; auth: string | undefined }[] = []
  on('http.fetch', (_, e) => {
    requests.push({ url: e.url, auth: e.init?.auth })
    const { status, text } = list()

    return { value: { status, ok: status === 200, headers: {}, text } }
  })

  return requests
}

/** Project を取得できない理由の表示を返す。 */
const projectsNotice = async ($: Engine) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const notice = await ui.find({ type: 'Text', text: /Project を取得できない/ })
  await ui.unmount()

  return notice?.text
}

test('Project を一番上に出し、押すとその画面を開く', async ($, on) => {
  const opened = recordOpened(on)
  const requests = serveProjects(on, () =>
    projectsAnswer(project('chan_abc123', { name: '週次 レポート' })),
  )
  await start(
    $,
    on,
    () =>
      answer(JSON.stringify([session('a'), session('b', { pinned: true })])),
    SIGNED_IN,
  )

  expect(requests).toEqual([
    {
      url: 'https://api.anthropic.com/v1/code/channels?scope=joined&limit=200',
      auth: 'h',
    },
  ])
  expect(await listTexts($)).toEqual([
    'Projects',
    '週次 レポート',
    'Pinned',
    'b',
    'Idle',
    'a',
  ])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await iconAlt(ui, 'chan_abc123', LIST)).toBe('Project')
  await click(ui, 'chan_abc123')
  await ui.unmount()

  expect(opened).toEqual([openCommand('project/chan_abc123')])
})

test('アーカイブした Project と、id の形が違うものは並べない', async ($, on) => {
  serveProjects(on, () =>
    projectsAnswer(
      project('chan_archived', { archived_at: '2026-12-01T00:00:00Z' }),
      project('../settings'),
      null,
      project('chan_unnamed', { name: null }),
    ),
  )
  await start($, on, undefined, SIGNED_IN)

  expect(await listTexts($)).toEqual(['Projects', 'Untitled project'])
})

test('増えた Project は、1分ごとの取得で出る', async ($, on) => {
  let projects = [project('chan_a')]
  const requests = serveProjects(on, () => projectsAnswer(...projects))
  const { clock } = await start($, on, undefined, SIGNED_IN)
  projects = [project('chan_a'), project('chan_b')]

  await clock.advance(PROJECTS_REFRESH_MS - 1)
  expect(requests.length).toBe(1)
  expect(await rowIds($)).toEqual(['chan_a'])

  await clock.advance(1)
  expect(await rowIds($)).toEqual(['chan_a', 'chan_b'])
})

test('Project を取得できないときは、前の一覧を残して理由を出し、戻れば消す', async ($, on) => {
  const working = projectsAnswer(project('chan_a'))
  let served = working
  serveProjects(on, () => served)
  const { clock } = await start(
    $,
    on,
    () => answer(JSON.stringify([session('a')])),
    SIGNED_IN,
  )
  expect(await projectsNotice($)).toBeUndefined()

  for (const [failed, reason] of [
    [{ status: 503, text: '' }, 'HTTP 503'],
    [{ status: 200, text: '{}' }, 'Project の一覧の形式が想定と違う'],
  ] as const) {
    served = failed
    await clock.advance(PROJECTS_REFRESH_MS)
    expect(await projectsNotice($)).toBe(`Project を取得できない: ${reason}`)
    expect(await rowIds($)).toEqual(['chan_a', 'a'])
  }

  served = working
  await clock.advance(PROJECTS_REFRESH_MS)
  expect(await projectsNotice($)).toBeUndefined()
})

test('ログイン情報を使えなければ、通信せずにセッションと理由を出す', async ($, on) => {
  const requests = serveProjects(on, () => projectsAnswer(project('chan_a')))
  await start($, on, () => answer(JSON.stringify([session('a')])))

  expect(requests).toEqual([])
  expect(await listTexts($)).toEqual(['Idle', 'a'])
  expect(await projectsNotice($)).toBe(
    'Project を取得できない: ログイン情報を使えない',
  )
})

test('Project の行を長押ししても、メニューを出さず、移りもしない', async ($, on) => {
  const opened = recordOpened(on)
  serveProjects(on, () => projectsAnswer(project('chan_a')))
  await start($, on, undefined, SIGNED_IN)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await longPress(ui, 'chan_a')
  expect(await menuTexts(ui)).toEqual([])
  await ui.unmount()

  expect(opened).toEqual([])
})

test('一覧を取得できないときは理由を出す', async ($, on) => {
  await start($, on, () => answer('not allowed', true))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /not allowed/ })).toBeDefined()
  await ui.unmount()
})

test('長いタイトルは切らずに渡し、幅に合わせた省略は画面に任せる', async ($, on) => {
  const title = 'パネルの幅に収まらない長さのセッションのタイトル'
  await start($, on, () => answer(JSON.stringify([session('a', { title })])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: title, ...LIST })).toBeDefined()
  await ui.unmount()
})

test('デスクトップ以外では、ボタンを出さない', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))

  for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    await ui.unmount()
  }
})

test('デスクトップアプリでは、始まったときにパネルを開く', async ($, on) => {
  const { opened } = await start($, on)

  expect(opened).toEqual(['session-tabs'])
})

test('ターミナルだけのセッションでは、パネルを開かない', async ($, on) => {
  const { opened } = await start($, on, undefined, {
    surfaces: ['terminal'],
  })

  expect(opened).toEqual([])
})

test('すでに開いていれば、画面がつながり直しても開き直さない', async ($, on) => {
  const { clock, opened } = await start($, on)
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:1' })
  await clock.settle()

  expect(opened).toEqual(['session-tabs'])
})

test('画面が狭くて表示されないときは、開くコマンドを知らせる', async ($, on) => {
  const { toasts } = await start($, on, undefined, {
    placed: { isPlaced: false, reason: 'narrow' },
  })

  expect(toasts).toEqual(['/session-tabs でセッションのパネルを開ける'])
})

test('利用者が閉じた記録があれば、コマンドで開くまで開かない', async ($, on) => {
  let isRecorded = true
  on('state.get', (_, e, next) =>
    e.key === 'isDismissed' && isRecorded
      ? { value: { value: true, version: 1 } }
      : next(e),
  )
  on('state.set', (_, e, next) => {
    isRecorded = isRecorded && e.key !== 'isDismissed'

    return next(e)
  })
  const { opened } = await start($, on)
  expect(opened).toEqual([])

  await $.command.run({
    command: 'session-tabs',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })
  expect(opened).toEqual(['session-tabs'])
  expect(isRecorded).toBe(false)
})
