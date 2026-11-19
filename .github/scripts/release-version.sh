#!/usr/bin/env bash
# Decides the next release version and writes its notes.
#
# Called by .github/workflows/release.yml; also safe to run by hand from the
# repository root to preview what the next release would be — it reads git and
# writes nothing but the notes file:
#
#   .github/scripts/release-version.sh            # preview against HEAD
#   HEAD_REF=origin/dev .github/scripts/release-version.sh
#
# The rules (docs/08-deployment.md §13), read from Conventional Commit subjects
# since the newest `vX.Y.Z` tag reachable from HEAD_REF:
#
#   `type!:` or a `BREAKING CHANGE:` footer  → major
#   `feat:`                                  → minor
#   anything else — fix, docs, ci, refactor… → patch
#
# "Anything else is a patch" is deliberate: every release gets a version, even
# one that changes only documentation, so `main` always points at a tag.
#
# Nothing here is a dependency. The alternative was semantic-release, which is
# built around "a push to the release branch publishes" — the opposite of this
# repository's order, where the deploy must succeed before a tag exists (ADR-0008).
#
# Environment:
#   HEAD_REF         the commit being released                    (default HEAD)
#   INITIAL_VERSION  used when no tag exists yet                 (default v1.0.0)
#   NOTES_FILE       where the release notes are written  (default release-notes.md)
#   REPO_URL         for the compare link; set by the workflow        (optional)
#   GITHUB_OUTPUT    set by Actions; outputs go there as well as to stdout

set -euo pipefail

head_ref="${HEAD_REF:-HEAD}"
initial="${INITIAL_VERSION:-v1.0.0}"
notes_file="${NOTES_FILE:-release-notes.md}"
repo_url="${REPO_URL:-}"

head_sha="$(git rev-parse --verify "${head_ref}^{commit}")"

# The newest release tag reachable from the commit being released. `--match`
# keeps any other tag someone might push from being read as a version.
previous="$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' \
  "$head_sha" 2>/dev/null || true)"

if [ -z "$previous" ]; then
  version="$initial"
  bump="initial"
else
  if [ "$(git rev-list --count "${previous}..${head_sha}")" -eq 0 ]; then
    echo "nothing to release: ${head_sha:0:7} is already ${previous}" >&2
    exit 1
  fi

  range="${previous}..${head_sha}"
  subjects="$(git log --no-merges --format=%s "$range")"
  bodies="$(git log --no-merges --format=%B "$range")"

  if grep -qE '^[a-z]+(\([^)]*\))?!:' <<<"$subjects" ||
    grep -qE '^BREAKING[ -]CHANGE:' <<<"$bodies"; then
    bump="major"
  elif grep -qE '^feat(\([^)]*\))?:' <<<"$subjects"; then
    bump="minor"
  else
    bump="patch"
  fi

  IFS=. read -r major minor patch <<<"${previous#v}"
  case "$bump" in
    major) version="v$((major + 1)).0.0" ;;
    minor) version="v${major}.$((minor + 1)).0" ;;
    patch) version="v${major}.${minor}.$((patch + 1))" ;;
  esac
fi

if git rev-parse -q --verify "refs/tags/${version}" >/dev/null; then
  echo "tag ${version} already exists but is not reachable from ${head_sha:0:7}" >&2
  echo "— a release was cut from a commit that is not on this branch" >&2
  exit 1
fi

# ─── notes ───────────────────────────────────────────────────────────────────
# Grouped by what a reader of a release wants first. A breaking commit is listed
# under Breaking changes only, not again under its type.
{
  if [ "$bump" = "initial" ]; then
    echo "First tagged release. Everything before it is recorded in the five"
    echo "completed plans under \`docs/plans/\`, and in the commit history."
  else
    breaking="" features="" fixes="" other=""
    while IFS=$'\t' read -r sha subject; do
      body="$(git log -1 --format=%B "$sha")"
      line="- ${subject} (${sha})"
      if grep -qE '^[a-z]+(\([^)]*\))?!:' <<<"$subject" ||
        grep -qE '^BREAKING[ -]CHANGE:' <<<"$body"; then
        breaking+="${line}"$'\n'
      elif grep -qE '^feat(\([^)]*\))?:' <<<"$subject"; then
        features+="${line}"$'\n'
      elif grep -qE '^fix(\([^)]*\))?:' <<<"$subject"; then
        fixes+="${line}"$'\n'
      else
        other+="${line}"$'\n'
      fi
    done < <(git log --no-merges --reverse --format=$'%h\t%s' "$range")

    section() {
      # An `if`, not `[ -n … ] &&`: under `set -e` a false test as the last
      # command of a function makes it return non-zero and ends the script.
      if [ -n "$2" ]; then
        printf '## %s\n\n%s\n' "$1" "$2"
      fi
    }
    section "Breaking changes" "$breaking"
    section "Features" "$features"
    section "Fixes" "$fixes"
    section "Other" "$other"

    if [ -n "$repo_url" ]; then
      echo "**Full diff:** ${repo_url}/compare/${previous}...${version}"
    fi
  fi
} >"$notes_file"

echo "previous: ${previous:-none}"
echo "bump:     ${bump}"
echo "version:  ${version}"
echo "commit:   ${head_sha}"
echo "notes:    ${notes_file}"

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  {
    echo "version=${version}"
    echo "previous=${previous}"
    echo "bump=${bump}"
    echo "sha=${head_sha}"
  } >>"$GITHUB_OUTPUT"
fi
