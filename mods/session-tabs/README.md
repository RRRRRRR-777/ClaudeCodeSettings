# session-tabs

Claude デスクトップアプリの右側のパネルに、Claude Project とほかのセッションを並べる MOD。
サイドバーを開かずに、別の Project やセッションへ移れる。

## インストール
ターミナルで起動した Claude Code の入力欄で、次を実行する。

```
/plugin install session-tabs --marketplace RRRRRRR-777/ClaudeCodeSettings
```

`Add marketplace?` には `y` と答え、次の画面で user を選ぶ。

シェルから入れるときは、次を実行する。

```bash
claude plugin install session-tabs --marketplace RRRRRRR-777/ClaudeCodeSettings
```

インストールしたあとに始めたセッションから、パネルが自動で開く。

## 使い方
| 操作 | 動き |
|---|---|
| 行をクリックする | その Project かセッションへ移る |
| セッションの行を長押しする、または右クリックする | メニューを開く |
| 見出しをクリックしてから ↑↓ | 行を選ぶ |
| Enter | 選んだ Project かセッションへ移る |
| ⌘. | サイドパネルを隠す、または表示する |
| `/session-tabs` | 閉じたパネルを開き直す |

- 見出しは、サイドバーを状態別に分けたときと同じ Pinned、Needs input、Ready for review、Working、Idle にする
- 参加している Project は、Projects の見出しで一番上に並べる。登録は要らない
- セッションの表示は20件までとし、超えた分は Idle の古いものから減らす。Idle 以外と Project は減らさない

メニューでは、サイドバーと同じ次の操作を選べる。選ぶと、確認なしで実行する。

| 項目 | 出る条件 |
|---|---|
| Pin、Unpin | いつも、どちらか一方 |
| Mark as read | 未読のとき |
| Mark as unread | 待機中のとき |
| Mark as completed | 入力待ちかエラーのとき |
| Archive | いつも。実行中などでアーカイブできないときは、アプリが理由を知らせる |

## Project の一覧の取得方法
- セッションごとに1分に1回、Claude Code のログインを使って `api.anthropic.com` から取得する。ほかの宛先には送らない
- ログイン情報は Claude Code が通信に付ける。MOD は中身を読めない
- 公開の仕様がない API を使うため、アプリの更新で取得できなくなることがある。取得できないときは、パネルの下に理由を表示する

## 動作環境
- macOS の Claude デスクトップアプリの Code タブ。バージョン 19.9903.1 で確認した
- ターミナル、VS Code、スマートフォンでは一覧を表示しない

## 制限
- ↑↓ を使える間は、アプリのほかのショートカットが反映されないことがある。Esc を押すと戻る
- Project の中のチャットは並べない。Project の行には、入力待ちや未読などの状態とメニューを表示しない
- Project の画面ではパネルを使えない。Project のチャットはクラウドで動き、Mac のアプリのセッション一覧を読めないため
- サイドバーの分け方を変えても、パネルの見出しは変わらない
