import { expect, mock, test } from 'claude-code/testing'
import type { Engine, Mounted } from 'claude-code/testing'
import type { On, RenderSurface, UiOpenResult } from 'claude-code'

const REFRESH_MS = 5000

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
  surfaces: readonly RenderSurface[] = ['desktop'],
  placed: UiOpenResult = { isPlaced: true },
) => {
  const clock = mock.clock(on)
  mock.store(on)
  const opened: string[] = []
  const toasts: string[] = []
  const calls: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.surfaces', () => ({ value: surfaces }))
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

const buttonKeys = async ($: Engine) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const buttons = await ui.findAll({ type: 'Button', ...LIST })
  await ui.unmount()

  return buttons.map(button => button.key)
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

test('10件を超えたら Idle の古い順に減らし、ほかの見出しは減らさない', async ($, on) => {
  const idle = Array.from({ length: 11 }, (_, index) => `idle${index}`)
  await start($, on, () =>
    answer(
      JSON.stringify([
        ...idle.map(id => session(id)),
        session('waiting', { state: 'needs_input' }),
        session('pinned', { pinned: true }),
      ]),
    ),
  )

  expect(await buttonKeys($)).toEqual(['pinned', 'waiting', ...idle.slice(0, 8)])
})

test('固定や入力待ちだけで10件を超えても、すべて出す', async ($, on) => {
  const waiting = Array.from({ length: 11 }, (_, index) => `w${index}`)
  await start($, on, () =>
    answer(
      JSON.stringify([
        session('idle'),
        ...waiting.map(id => session(id, { state: 'needs_input' })),
      ]),
    ),
  )

  expect(await buttonKeys($)).toEqual(waiting)
})

test('サイドチャットは並べない', async ($, on) => {
  await start($, on, () =>
    answer(JSON.stringify([session('a'), session('side', { sideChat: true })])),
  )

  expect(await buttonKeys($)).toEqual(['a'])
})

test('押すと、そのセッションのリンクを開く', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () => answer(JSON.stringify([session('a'), session('b')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'b' })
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

  expect(await buttonKeys($)).toEqual(['b'])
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

test('印は Button の外に置く。Client の中の Button は Svg を描けないため', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const button = await ui.find({ key: 'a', type: 'Button', ...LIST })
  expect(JSON.stringify(button)).not.toContain('"Svg"')
  expect(button?.text).toBe('a')
  await ui.unmount()
})

const PROJECT_URL = 'https://claude.ai/code/project/chan_abc123'

const runCommand = ($: Engine, args: string) =>
  $.command.run({
    command: 'session-tabs',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })

test('登録した Project を一番上に出し、押すとその画面を開く', async ($, on) => {
  const opened = recordOpened(on)
  await start($, on, () =>
    answer(JSON.stringify([session('a'), session('b', { pinned: true })])),
  )

  const { text } = await runCommand($, `add ${PROJECT_URL}?thread=x 週次 レポート`)
  expect(text).toBe('「週次 レポート」を登録した。')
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
  await ui.press({ key: 'chan_abc123' })
  await ui.unmount()

  expect(opened).toEqual([openCommand('project/chan_abc123')])
})

test('アプリのリンクでも登録でき、同じ Project は名前だけを変える', async ($, on) => {
  await start($, on)
  await runCommand($, `add ${PROJECT_URL} 前の名前`)
  await runCommand($, 'add claude://claude.ai/epitaxy/project/chan_def456 別')
  await runCommand($, `add ${PROJECT_URL} 新しい名前`)

  expect(await listTexts($)).toEqual(['Projects', '新しい名前', '別'])
})

test('名前を指定して登録を消す', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))
  await runCommand($, `add ${PROJECT_URL} 週次`)

  const missing = await runCommand($, 'remove 月次')
  expect(missing.text).toBe('「月次」という名前の Project は登録されていない。')
  expect(await listTexts($)).toEqual(['Projects', '週次', 'Idle', 'a'])

  await runCommand($, 'remove 週次')
  expect(await listTexts($)).toEqual(['Idle', 'a'])
})

test('Project のリンクでない、または名前がない登録は、使い方を返して何も変えない', async ($, on) => {
  await start($, on, () => answer(JSON.stringify([session('a')])))

  for (const args of [
    `add ${PROJECT_URL}`,
    'add https://example.com/code/project/chan_abc123 名前',
    'add https://claude.ai/code/session_abc123 名前',
    'remove',
    'list',
  ]) {
    const { text } = await runCommand($, args)
    expect(text).toContain('使い方')
  }
  expect(await listTexts($)).toEqual(['Idle', 'a'])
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
  const { opened } = await start($, on, undefined, ['terminal'])

  expect(opened).toEqual([])
})

test('すでに開いていれば、画面がつながり直しても開き直さない', async ($, on) => {
  const { clock, opened } = await start($, on)
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:1' })
  await clock.settle()

  expect(opened).toEqual(['session-tabs'])
})

test('画面が狭くて表示されないときは、開くコマンドを知らせる', async ($, on) => {
  const { toasts } = await start($, on, undefined, ['desktop'], {
    isPlaced: false,
    reason: 'narrow',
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

  await runCommand($, '')
  expect(opened).toEqual(['session-tabs'])
  expect(isRecorded).toBe(false)
})
