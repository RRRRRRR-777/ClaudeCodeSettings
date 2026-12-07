import type { Register, ThemeSetArgs } from 'claude-code'

// 見出しはアクセント色の太字で大きめにし、本文は文字と行間を詰める。
// 自分の発言は青い吹き出しにして往復の区切りを見せる。
// 色は名前で指定しているので、ライトとダークの両方でアプリの配色に従う。
const LOOK: ThemeSetArgs = {
  style: {
    Heading: { color: 'text-accent', fontWeight: 'bold', fontSize: 18, lineHeight: 26 },
    Text: { fontSize: 14, lineHeight: 21 },
    UserMessage: { backgroundColor: 'fill-accent', color: 'on-accent', radius: 12 },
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
