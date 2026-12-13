/** 行のメニューで選べる操作。 */
export type TabAction =
  | 'pin'
  | 'unpin'
  | 'markRead'
  | 'markUnread'
  | 'complete'
  | 'archive'

export type SessionTab = {
  id: string
  title: string
  state: string
  link: string
  menu: TabAction[]
  /** メニューの最後に、押せない文字で出す案内。 */
  menuNote: string | null
}

export type SessionSection = { title: string; tabs: SessionTab[] }

export type SessionTabs = { sections: SessionSection[]; error: string | null }

export type Project = { id: string; name: string }

export type ProjectList = { projects: Project[]; error: string | null }

declare module 'claude-code' {
  interface PluginState {
    'session-tabs': {
      view: Shaped<SessionTabs>
      projectList: ProjectList
      isDismissed: boolean
    }
  }
}
