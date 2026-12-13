import type { SessionSection, SessionTab } from '../types'
import { sessionMenu } from './menu'

const MAX_TABS = 20
const APP_LINK = /^claude:\/\/claude\.ai\/[\w/-]+$/

export type ListedSession = {
  sessionId: string
  title: string
  link: string
  state?: string
  prState?: string
  pinned?: boolean
  sideChat?: boolean
  /** アプリがこのセッションのプロセスを動かしている。 */
  live?: boolean
  /** 最後に使われた時刻。開いただけや、プロセスが終わっただけでは変わらない。 */
  lastActivityAt?: string
}

/** サイドバーを状態別に分けたときの見出しと、その並び順。 */
const SECTION_TITLES = [
  'Pinned',
  'Needs input',
  'Ready for review',
  'Working',
  'Idle',
] as const

type SectionTitle = (typeof SECTION_TITLES)[number]

const isListedSession = (value: unknown): value is ListedSession => {
  const session = value as Partial<ListedSession> | null

  return (
    typeof session?.sessionId === 'string' &&
    typeof session.title === 'string' &&
    typeof session.link === 'string' &&
    APP_LINK.test(session.link)
  )
}

/** アプリ(バージョン 19.9903.1)と同じ順に判定する。未読は見出しを分けず、印だけで示す。 */
const sectionOf = ({
  pinned,
  state,
  prState,
}: ListedSession): SectionTitle => {
  if (pinned === true) {
    return 'Pinned'
  }

  if (state === 'needs_input' || state === 'failed') {
    return 'Needs input'
  }

  if (state === 'working') {
    return 'Working'
  }

  return prState === 'OPEN' ? 'Ready for review' : 'Idle'
}

const toTab = ({
  sessionId,
  title,
  link,
  state = 'idle',
  pinned = false,
}: ListedSession): SessionTab => ({
  id: sessionId,
  title,
  state,
  link,
  ...sessionMenu({ state, pinned }),
})

/** アプリのセッション一覧(JSON文字列)を読む。サイドチャットは親のセッションの中で開くものなので除く。 */
export const toSessions = (listJson: string): ListedSession[] => {
  const listed: unknown = JSON.parse(listJson)

  if (!Array.isArray(listed)) {
    throw new Error('セッション一覧の形式が想定と違う')
  }

  return listed
    .filter(isListedSession)
    .filter(session => session.sideChat !== true)
}

type SessionDetail = {
  isArchived?: boolean
  lastActivityAt?: string
}

/** アプリのセッションの詳細(JSON文字列)を読む。 */
export const toSessionDetail = (sessionJson: string): SessionDetail =>
  JSON.parse(sessionJson) ?? {}

/**
 * セッションを、並び順を保ってサイドバーと同じ見出しに分ける。
 * アーカイブの接続待ちのものは、アーカイブしたものと同じく並べない。
 * 件数の上限で減らすのは Idle だけにして、固定や入力待ちが隠れないようにする。
 */
export const groupSessions = (
  listed: readonly ListedSession[],
  reservedIds: readonly string[],
): SessionSection[] => {
  const sessions = listed.filter(
    ({ sessionId }) => !reservedIds.includes(sessionId),
  )
  const isIdle = (session: ListedSession) => sectionOf(session) === 'Idle'
  const idleRoom = Math.max(
    0,
    MAX_TABS - sessions.filter(session => !isIdle(session)).length,
  )
  const shown = [
    ...sessions.filter(session => !isIdle(session)),
    ...sessions.filter(isIdle).slice(0, idleRoom),
  ]

  return SECTION_TITLES.map(title => ({
    title,
    tabs: shown.filter(session => sectionOf(session) === title).map(toTab),
  })).filter(section => section.tabs.length > 0)
}
