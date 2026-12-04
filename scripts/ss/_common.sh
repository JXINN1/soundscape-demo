#!/usr/bin/env bash
# Shared helpers for the Soundscape edit loop (try → look at the Preview link → keep or drop).
set -euo pipefail

say()  { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
ok()   { printf '\033[32m✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# Must be run from the project folder (the one with package.json and .git).
[ -f package.json ] && [ -d .git ] || die "Run this inside your soundscape-demo folder (cd soundscape-demo)."

MAIN_BRANCH="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
[ -n "$MAIN_BRANCH" ] || MAIN_BRANCH="main"

current_branch() { git rev-parse --abbrev-ref HEAD; }

require_clean() {
  if [ -n "$(git status --porcelain)" ]; then
    warn "You have unsaved changes:"
    git status --short | head -20
    die "Commit them (git add -A && git commit -m '…') or discard them (git checkout -- . && git clean -fd), then run again."
  fi
}

verify() {
  # Same checks as the project README; --quick skips the (slower) unit + database tests.
  if [ -n "${QUICK:-}" ]; then say "Checking the code (typecheck, build)"; else say "Checking the code (typecheck, tests, build)"; fi
  npm run -s typecheck || die "Typecheck failed — nothing was pushed."
  if [ -z "${QUICK:-}" ]; then npm test --silent || die "Tests failed — nothing was pushed."; fi
  npm run -s build >/tmp/soundscape-build.log 2>&1 || { tail -40 /tmp/soundscape-build.log; die "Build failed — nothing was pushed."; }
  ok "All checks passed"
}

# Make this folder's files identical to <source dir>, keeping local-only things
# (.git, node_modules, .next, .env*.local, .vercel, supabase/.temp). Uses rsync, or tar when rsync is missing.
sync_tree() {
  local src="$1"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude .git --exclude node_modules --exclude .next --exclude '.env*.local' \
      --exclude .vercel --exclude supabase/.temp --exclude test-results --exclude playwright-report \
      "$src/" ./
    return
  fi
  local keep; keep="$(mktemp -d)"
  [ -d supabase/.temp ] && mv supabase/.temp "$keep/supabase-temp"
  find . -mindepth 1 -maxdepth 1 ! -name .git ! -name node_modules ! -name .next ! -name .vercel ! -name '.env*.local' -exec rm -rf {} +
  (cd "$src" && tar cf - --exclude .git --exclude node_modules --exclude .next --exclude '.env*.local' --exclude .vercel .) | tar xf -
  if [ -d "$keep/supabase-temp" ]; then mkdir -p supabase && mv "$keep/supabase-temp" supabase/.temp; fi
  rm -rf "$keep"
}

migrations_changed_vs_main() {
  git diff --name-only "origin/$MAIN_BRANCH"...HEAD -- supabase/migrations 2>/dev/null | grep -q . && return 0 || return 1
}

preview_hint() {
  local b; b="$(current_branch)"
  say "Your Preview link"
  echo "  Vercel builds a separate Preview for branch '$b' in ~1–2 minutes. Open it from either place:"
  echo "   • vercel.com → your project → Deployments → the row for '$b' → Visit"
  echo "   • GitHub → your repo → branch '$b' → the ✓ next to the latest commit → 'Vercel – Preview' → Details"
  if command -v npx >/dev/null 2>&1 && [ -d .vercel ]; then
    echo "  Latest deployments (vercel CLI):"
    npx --yes vercel ls 2>/dev/null | head -8 || true
  fi
  echo "  Production (your normal link) is unchanged until you run: bash scripts/ss/keep.sh"
}
