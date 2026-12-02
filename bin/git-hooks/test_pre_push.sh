#!/bin/sh
# pre-push フックのテスト
# 実行: sh bin/git-hooks/test_pre_push.sh
# 一時ディレクトリは TMPDIR の下に作る

set -u
repo=$(git rev-parse --show-toplevel)
hook="$repo/bin/git-hooks/pre-push"
work=$(mktemp -d "${TMPDIR:-/tmp}/pre-push-test.XXXXXX")
zero=0000000000000000000000000000000000000000
head=$(git -C "$repo" rev-parse HEAD)
# memory-writing.md を変えた、HEAD より前のコミット
older=$(git -C "$repo" log --format=%H -- rules/memory-writing.md | sed -n 2p)
failed=0

run_hook() {
  # $1: 写しの置き場所, $2: フックへ渡す1行
  (cd "$repo" && printf '%s\n' "$2" | CLAUDE_RULES_DIR="$1" sh "$hook" origin url 2>/dev/null)
}

check() {
  if [ "$1" -eq 0 ]; then
    echo "ok: $2"
  else
    echo "NG: $2"
    failed=1
  fi
}

d="$work/main"
run_hook "$d" "refs/heads/main $head refs/heads/main $zero"
git -C "$repo" show "$head:rules/memory-writing.md" | cmp -s - "$d/memory-writing.md"
check $? "main への push で、写しが push した版になる"

d="$work/older"
run_hook "$d" "refs/heads/main $older refs/heads/main $zero"
git -C "$repo" show "$older:rules/memory-writing.md" | cmp -s - "$d/memory-writing.md"
check $? "作業ツリーではなく、push するコミットの版を写す"

d="$work/other"
run_hook "$d" "refs/heads/feature $head refs/heads/feature $zero"
[ ! -e "$d/memory-writing.md" ]
check $? "main 以外への push では、写しを書かない"

d="$work/delete"
run_hook "$d" "(delete) $zero refs/heads/main $head"
[ ! -e "$d/memory-writing.md" ]
check $? "main を消す push では、写しを書かない"

blocker="$work/blocker"
: > "$blocker"
run_hook "$blocker/rules" "refs/heads/main $head refs/heads/main $zero"
check $? "写しの置き場所を作れなくても、push を止めない"

exit "$failed"
