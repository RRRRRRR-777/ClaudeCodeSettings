export type SessionTab = {
  id: string
  title: string
  state: string
  link: string
}

export type SessionSection = { title: string; tabs: SessionTab[] }

export type SessionTabs = { sections: SessionSection[]; error: string | null }

declare module 'claude-code' {
  interface PluginState {
    'session-tabs': { view: Shaped<SessionTabs>; isDismissed: boolean }
  }
}
