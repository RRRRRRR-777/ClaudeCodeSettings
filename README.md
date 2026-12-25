# ClaudeCodeSettings

## 規則の写しの自動同期
- Claude Code が読むのは `~/.claude/rules/` の写しで、正はこのリポジトリの `rules/*.md`
  - 読み込ませない規則は `archive/` に置く。フックは `rules/` の直下の `.md` だけを写す
  - 必要なときだけ読む資料は `references/` に置く。写しは作らず、`rules/answer-format.md` から場所を指す
  - 複数の PC で使うため、`rules/*.md` には PC ごとに変わるパスを書かない。場所はリポジトリ名からの相対パスで書くか、各 PC の `~/.claude/CLAUDE.md` に書く
  - フックは写しを消さない。rules から外した規則は、各 Mac の `~/.claude/rules/` から手で消す
- main へ push すると、pre-push フック `bin/git-hooks/pre-push` が、push するコミットの `rules/*.md` を写しへ書く
  - 作業ツリーから読まないため、未コミットの変更とレビュー前の版は写しに入らない
  - push が拒否されても、写しは書かれる。そのときは push をやり直すか、下の戻し方で戻す
- 有効にする: clone したあと、リポジトリで `git config core.hooksPath bin/git-hooks` を1回実行する
- テスト: `sh bin/git-hooks/test_pre_push.sh`
- 戻し方
  - 写しを前の版に戻す: `git show <コミット>:rules/answer-format.md > ~/.claude/rules/answer-format.md`
  - 自動同期をやめる: `git config --unset core.hooksPath`
