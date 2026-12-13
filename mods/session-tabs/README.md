# session-tabs

Claude デスクトップアプリの右側のパネルに、ほかのセッションを並べる MOD。
サイドバーを開かずに、別のセッションへ移れる。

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
| 行をクリックする | そのセッションへ移る |
| 見出しをクリックしてから ↑↓ | 行を選ぶ |
| Enter | 選んだセッションへ移る |
| ⌘. | サイドパネルを隠す、または表示する |
| `/session-tabs` | 閉じたパネルを開き直す |
| `/session-tabs add <Project のリンク> <名前>` | Claude Project をパネルに登録する |
| `/session-tabs remove <名前>` | Project の登録を消す |

- 見出しは、サイドバーを状態別に分けたときと同じ Pinned、Needs input、Ready for review、Working、Idle にする
- 登録した Project は、Projects の見出しで一番上に並べる。登録は、この Mac のすべてのセッションで共有する
- 表示は10件までとし、超えた分は Idle の古いものから減らす。Idle 以外と Project は減らさない

## 動作環境
- macOS の Claude デスクトップアプリの Code タブ。バージョン 19.9903.1 で確認した
- ターミナル、VS Code、スマートフォンでは一覧を表示しない

## 制限
- ↑↓ を使える間は、アプリのほかのショートカットが反映されないことがある。Esc を押すと戻る
- Claude Project は自動では並ばない。MOD が使えるセッションの一覧に、Project が含まれないため
- Project の行には、入力待ちや未読などの状態を表示しない
- サイドバーの分け方を変えても、パネルの見出しは変わらない
