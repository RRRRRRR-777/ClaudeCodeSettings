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

// 返信の中で、自分の質問を引用したコードブロックを、青い枠として扱う。
// 引用の形は2つある。「閣下」をコードブロックの直前の行に置く形と、コードブロックの1行目に置く形。
// 前の形は rules/answer-format.md の書き方で、後の形はそれより前の書き方。
// Desktop はコードブロックの色を変えられないため、その枠だけを自前の青い枠に描き替える。
// 青は自分の吹き出しに描かれる色に合わせた値で、文字は白にする。
const QUOTE_BG = '#306ed7'
const QUOTE_TEXT = '#ffffff'
const QUOTE = /^(?:閣下[ \t]*\n```[^\n]*\n([\s\S]*?)|```[^\n]*\n(閣下\n[\s\S]*?))\n```[ \t]*$/gm

type Part = { kind: 'text' | 'quote'; text: string }

// 返信を、引用の枠とそれ以外の本文に順に分ける。
const splitQuotes = (text: string): Part[] => {
  const parts: Part[] = []
  let last = 0
  for (const m of text.matchAll(QUOTE)) {
    const start = m.index ?? 0
    const before = text.slice(last, start).trim()
    if (before !== '') parts.push({ kind: 'text', text: before })
    parts.push({ kind: 'quote', text: m[1] !== undefined ? `閣下\n${m[1]}` : (m[2] ?? '') })
    last = start + m[0].length
  }
  const rest = text.slice(last).trim()
  if (rest !== '') parts.push({ kind: 'text', text: rest })
  return parts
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

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.isSummary) {
      return next(e)
    }
    const parts = splitQuotes(e.props.text)
    if (!parts.some(part => part.kind === 'quote')) {
      return next(e)
    }
    // アプリ自身に描かせる本文は1か所だけにする。2か所以上にすると、2つ目からが表示されないため。
    // 最初の本文はアプリに描かせて見出しや本文のテーマを当て、2つ目からの本文は Markdown で描く。
    const firstText = parts.findIndex(part => part.kind === 'text')
    const body =
      firstText < 0
        ? null
        : await next({ ...e, props: { ...e.props, text: parts[firstText]?.text ?? '' } })
    const { Box, Text, Markdown } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" gap="sm">
        {parts.map((part, i) =>
          part.kind === 'quote' ? (
            <Box flexDirection="column" backgroundColor={QUOTE_BG} paddingX="md" paddingY="sm">
              {part.text.split('\n').map(line => (
                <Text color={QUOTE_TEXT}>{line === '' ? ' ' : line}</Text>
              ))}
            </Box>
          ) : i === firstText ? (
            body
          ) : (
            <Markdown text={part.text} />
          ),
        )}
      </Box>
    )
  })
}
