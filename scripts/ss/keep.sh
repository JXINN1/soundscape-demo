#!/usr/bin/env bash
# Publish the branch you are previewing: merge try/<name> into main → Vercel deploys Production.
#   bash scripts/ss/keep.sh            (uses the branch you're on)
#   bash scripts/ss/keep.sh <name>
source "$(dirname "$0")/_common.sh"
B="${1:+try/$1}"; B="${B:-$(current_branch)}"
[[ "$B" == try/* ]] || die "Switch to the try/… branch you want to publish (git switch try/<name>), or pass its name."
require_clean
git fetch -q origin
git switch -q "$MAIN_BRANCH"
git pull -q --ff-only origin "$MAIN_BRANCH"
say "Publishing $B to $MAIN_BRANCH"
git merge -q --no-ff "$B" -m "keep: ${B#try/}" || die "Merge conflict. Run: git merge --abort   — then ask Claude for help."
git push -q origin "$MAIN_BRANCH"
git tag -f "kept/${B#try/}" >/dev/null
git push -q -f origin "kept/${B#try/}" || true
git branch -q -d "$B" || true
git push -q origin --delete "$B" 2>/dev/null || true
ok "Live: Vercel is deploying Production now (~1–2 min). Changed your mind? bash scripts/ss/undo-last.sh"
