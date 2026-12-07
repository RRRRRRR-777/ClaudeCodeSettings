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

// 返信の先頭にある、1行目が「閣下」のコードブロックは、自分の質問を引用した枠として扱う。
// Desktop はコードブロックの色を変えられないため、その枠だけを自前の青い枠に描き替える。
// 残りの本文はアプリ自身に1回だけ描かせ、見出しや本文のテーマを当てたままにする。
// アプリに描かせる部分を2つ以上に分けると、2つ目からが表示されないため、先頭の枠だけを扱う。
// 先頭以外にある引用は、普通のコードブロックのまま残る。
// 青は自分の吹き出しに描かれる色に合わせた値で、文字は白にする。
const QUOTE_BG = '#306ed7'
const QUOTE_TEXT = '#ffffff'
const LEADING_QUOTE = /^\s*```[^\n]*\n(閣下\n[\s\S]*?)\n```[ \t]*(?:\n|$)/

// 先頭に続く引用を順に取り出し、残りの本文と分ける。
const splitLeadingQuotes = (text: string): { quotes: string[]; rest: string } => {
  const quotes: string[] = []
  let rest = text
  for (let m = LEADING_QUOTE.exec(rest); m !== null; m = LEADING_QUOTE.exec(rest)) {
    quotes.push(m[1] ?? '')
    rest = rest.slice(m[0].length)
  }
  return { quotes, rest: rest.trim() }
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
    const { quotes, rest } = splitLeadingQuotes(e.props.text)
    if (quotes.length === 0) {
      return next(e)
    }
    const body = rest === '' ? null : await next({ ...e, props: { ...e.props, text: rest } })
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" gap="sm">
        {quotes.map(quote => (
          <Box flexDirection="column" backgroundColor={QUOTE_BG} paddingX="md" paddingY="sm">
            {quote.split('\n').map(line => (
              <Text color={QUOTE_TEXT}>{line === '' ? ' ' : line}</Text>
            ))}
          </Box>
        ))}
        {body}
      </Box>
    )
  })
}
