#!/usr/bin/env bash
# Try an update on its own branch and get a Vercel Preview link. Production stays untouched.
#
#   bash scripts/ss/try.sh <update-folder-or-zip> <short-name>      # files from Claude (zip or unzipped folder)
#   bash scripts/ss/try.sh --here <short-name>                       # you edited files yourself in this folder
#   add --quick to skip the unit/database tests (typecheck + build still run)
#
# Example: bash scripts/ss/try.sh ~/Downloads/soundscape-update-mood-layer.zip mood-layer
source "$(dirname "$0")/_common.sh"

QUICK=""
ARGS=()
for a in "$@"; do [ "$a" = "--quick" ] && QUICK=1 || ARGS+=("$a"); done
[ "${#ARGS[@]}" -eq 2 ] || die "Usage: bash scripts/ss/try.sh <update.zip | update-folder | --here> <short-name>"
SRC="${ARGS[0]}"; NAME="$(echo "${ARGS[1]}" | tr 'A-Z ' 'a-z-' | tr -cd 'a-z0-9-')"
[ -n "$NAME" ] || die "Give the change a short name, e.g. mood-layer"
BRANCH="try/$NAME"

if [ "$SRC" = "--here" ]; then
  say "Saving your own edits on branch $BRANCH"
  git fetch -q origin || true
  git switch -c "$BRANCH" 2>/dev/null || git switch "$BRANCH"
else
  require_clean
  say "Starting from the latest $MAIN_BRANCH"
  git fetch -q origin
  git switch -q "$MAIN_BRANCH"
  git pull -q --ff-only origin "$MAIN_BRANCH"
  git switch -c "$BRANCH" 2>/dev/null || die "Branch $BRANCH already exists. Pick another name, or drop it first: bash scripts/ss/drop.sh $NAME"

  TMP=""
  if [ -f "$SRC" ] && [[ "$SRC" == *.zip ]]; then
    TMP="$(mktemp -d)"; unzip -q "$SRC" -d "$TMP"
    SRC="$TMP"
  fi
  [ -d "$SRC" ] || die "Not found: $SRC"
  # A zip from Claude contains one top folder; use it if package.json is inside.
  if [ ! -f "$SRC/package.json" ]; then
    INNER="$(find "$SRC" -mindepth 1 -maxdepth 2 -name package.json -print -quit | xargs -I{} dirname {})"
    [ -n "$INNER" ] && SRC="$INNER"
  fi
  [ -f "$SRC/package.json" ] || die "That update doesn't look like the Soundscape project (no package.json)."

  say "Copying the update into this folder (your .git, .env.local, .vercel and node_modules are kept)"
  sync_tree "$SRC"
  if [ -n "$TMP" ]; then rm -rf "$TMP"; fi
fi

say "Installing packages"
npm ci --silent >/dev/null 2>&1 || npm install --silent
verify

git add -A
if git diff --cached --quiet; then die "No differences from $MAIN_BRANCH — nothing to preview."; fi
git commit -q -m "try: $NAME"
ok "Saved as a commit on $BRANCH"
git --no-pager diff --stat "origin/$MAIN_BRANCH"...HEAD | tail -1

if migrations_changed_vs_main; then
  say "This change includes a database update"
  git --no-pager diff --name-only "origin/$MAIN_BRANCH"...HEAD -- supabase/migrations | sed 's/^/   /'
  echo "  Preview and Production share one Supabase database. Soundscape migrations are additive"
  echo "  (nothing is deleted), so the current Production keeps working after this."
  read -r -p "  Apply it now with 'npx supabase db push'? [y/N] " yn
  if [ "${yn:-n}" = "y" ] || [ "${yn:-n}" = "Y" ]; then
    # Newer Supabase CLIs push to a local Docker database unless told otherwise: target the linked project.
    if npx supabase db push --help 2>/dev/null | grep -q -- "--remote"; then DBFLAG="--remote"; else DBFLAG="--linked"; fi
    npx supabase db push "$DBFLAG" || die "Database update failed — nothing was pushed. Fix it, then run: npx supabase db push $DBFLAG && git push -u origin $BRANCH"
  else
    warn "Skipped. Run 'npx supabase db push --remote' before testing the Preview."
  fi
fi

say "Uploading branch $BRANCH to GitHub"
git push -q -u origin "$BRANCH"
ok "Pushed"
preview_hint
echo
echo "  Like it?    bash scripts/ss/keep.sh        → goes live on your normal link"
echo "  Don't?      bash scripts/ss/drop.sh        → thrown away, nothing changes"
echo "  Tweak more? edit files, then: bash scripts/ss/try.sh --here $NAME"
