#!/usr/bin/env bash
# Throw away a try/<name> branch (local + GitHub). Production is never touched.
#   bash scripts/ss/drop.sh            (the branch you're on)
#   bash scripts/ss/drop.sh <name>
source "$(dirname "$0")/_common.sh"
B="${1:+try/$1}"; B="${B:-$(current_branch)}"
[[ "$B" == try/* ]] || die "Nothing to drop: you're on '$B'. Give the name: bash scripts/ss/drop.sh <name>"
say "Dropping $B"
git reset -q --hard
git clean -qfd
git switch -q "$MAIN_BRANCH"
git branch -q -D "$B" 2>/dev/null || true
git push -q origin --delete "$B" 2>/dev/null || true
npm ci --silent >/dev/null 2>&1 || true
ok "Gone. You're back on $MAIN_BRANCH, exactly as Production."
warn "If that change had a database update, it stays applied (it's additive and harmless to the old code)."
