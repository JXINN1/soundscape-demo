#!/usr/bin/env bash
# Where am I? Lists the branch, open tries and the last published changes.
source "$(dirname "$0")/_common.sh"
git fetch -q origin --prune || true
say "You are on: $(current_branch)"
say "Open tries (each has its own Preview link)"
git branch -r --list 'origin/try/*' | sed 's#origin/##' || true
say "Last published changes on $MAIN_BRANCH"
git --no-pager log --merges -n 5 --format='  %ad  %s' --date=short "origin/$MAIN_BRANCH" || true
