#!/usr/bin/env bash
# Undo the last change you published with keep.sh: a new commit that reverses it → Production goes back.
# (For an instant rollback without git, use vercel.com → Deployments → previous one → ⋯ → Promote to Production.)
source "$(dirname "$0")/_common.sh"
require_clean
git fetch -q origin
git switch -q "$MAIN_BRANCH"
git pull -q --ff-only origin "$MAIN_BRANCH"
LAST="$(git log --merges -n 1 --format=%H)"
[ -n "$LAST" ] || die "No published change (merge) found to undo."
say "Undoing: $(git log -n 1 --format=%s "$LAST")"
git revert --no-edit -m 1 "$LAST" >/dev/null
git push -q origin "$MAIN_BRANCH"
ok "Reverted. Vercel is redeploying Production with the previous version."
warn "Database updates are not reverted (they are additive and safe to keep)."
