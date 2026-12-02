import type { Register } from 'claude-code'

// 「字下げ + 記号 + 空白 (+ チェックボックス) + 中身」の形の行かを見る
const LIST = /^(\s*)([*-]|\d+\.)\s+(\[[ xX]\]\s+)?(.*)$/

export const register: Register = on => {
  // Tab / Shift+Tab: 箇条書き行の字下げを2字ずつ増減する。
  // Tab は文字を変えないため prompt.edit に届かない。ui.key で先に受ける
  on('ui.key', { component: 'Prompt', key: 'tab' }, async ($, e, next) => {
    const { text, cursor } = await $.prompt.read()
    const start = text.lastIndexOf('\n', cursor - 1) + 1
    const end = text.indexOf('\n', cursor)
    const line = text.slice(start, end === -1 ? text.length : end)
    if (!LIST.test(line)) return next(e)

    if (!e.shift) {
      await $.prompt.fill({
        text: text.slice(0, start) + '  ' + text.slice(start),
        mode: 'replace',
        cursor: cursor + 2,
      })
      return {}
    }

    const cut = Math.min(2, /^ */.exec(line)![0].length)
    if (cut > 0) {
      await $.prompt.fill({
        text: text.slice(0, start) + text.slice(start + cut),
        mode: 'replace',
        cursor: cursor - cut,
      })
    }
    return {}
  })

  // 改行: 直前の行の記号を次の行へ引き継ぐ
  on('prompt.edit', async ($, e, next) => {
    const isNewline = e.start === e.end && (e.inputText === '\n' || e.inputText === '\r')
    if (!isNewline) return next(e)

    const lineStart = e.text.lastIndexOf('\n', e.start - 1) + 1
    const m = LIST.exec(e.text.slice(lineStart, e.start))
    if (!m) return next(e)

    const [, indent, marker, box, body] = m
    const after = e.text.slice(e.start)

    // 中身が空の行で改行 → 記号を消して箇条書きを終える
    if (body.trim() === '') {
      const text = e.text.slice(0, lineStart) + after
      return { text, cursor: lineStart }
    }

    const nextMarker = /^\d+\.$/.test(marker) ? `${parseInt(marker, 10) + 1}.` : marker
    const prefix = `\n${indent}${nextMarker} ${box ? '[ ] ' : ''}`
    const text = e.text.slice(0, e.start) + prefix + after
    return { text, cursor: e.start + prefix.length }
  })
}
