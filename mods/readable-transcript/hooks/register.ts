import type { Register, ThemeSetArgs } from 'claude-code'

// 見出しはアクセント色の太字で大きめにし、本文は文字と行間を詰める。
// 自分の発言は紺の吹き出しに白い文字にして往復の区切りを見せる。
// 見出しと本文の色は名前で指定し、ライトとダークの両方でアプリの配色に従う。
// 吹き出しは色の名前で指定すると既定の灰色のままだったため、どちらのモードでも読める紺と白を直接指定する。
const LOOK: ThemeSetArgs = {
  style: {
    Heading: { color: 'text-accent', fontWeight: 'bold', fontSize: 18, lineHeight: 26 },
    Text: { fontSize: 14, lineHeight: 21 },
    UserMessage: { backgroundColor: '#1f3a5f', color: '#ffffff', radius: 12 },
  },
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      const set = await $.theme.set(LOOK)
      if (!set.isDrawn) {
        $.ui.log(`readable-transcript: ${set.reason}`)
      }
    } catch (error) {
      $.ui.log(`readable-transcript: ${String(error)}`)
    }
    return next(e)
  })
}
