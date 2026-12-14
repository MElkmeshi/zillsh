#!/usr/bin/env bash
# Cuts a release of Zillsh (decision 0012), on main, with a clean tree:
#
#   scripts/release.sh X.Y.Z
#
# It sets the version in the root package.json and the apps', turns
# CHANGELOG.md's [Unreleased] section into [X.Y.Z] - <today>, with a new empty
# [Unreleased] above it, commits that as "Release vX.Y.Z" and makes the
# annotated tag vX.Y.Z. It never pushes: it prints the command that does.
#
# A git script, run on the host with git and the usual Unix tools: nothing of
# Zillsh runs. It works with macOS's bash 3.2 too.
set -euo pipefail

die() {
  printf 'Error: %s Nothing was changed.\n' "$*" >&2
  exit 1
}

# after A B: whether version A (X.Y.Z) comes after version B.
after() {
  local a b i
  IFS=. read -r -a a <<<"$1"
  IFS=. read -r -a b <<<"$2"
  for i in 0 1 2; do
    if ((10#${a[i]} != 10#${b[i]})); then
      ((10#${a[i]} > 10#${b[i]}))
      return
    fi
  done
  return 1
}

(($# == 1)) || {
  printf 'Usage: scripts/release.sh X.Y.Z\n' >&2
  exit 2
}
version=$1
tag=v$version
[[ $version =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] ||
  die "$version is not a version X.Y.Z (SemVer, without a pre-release or a build)."
cd "$(git rev-parse --show-toplevel)"
[[ $(git symbolic-ref --quiet --short HEAD || true) == main ]] || die 'Releases are cut on main: switch to it first.'
[[ -z $(git status --porcelain) ]] || die 'The working tree has changes: commit or stash them first.'
if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then die "The tag $tag exists already."; fi
latest=$(git tag --list 'v*' --sort=-version:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)
if [[ -n $latest ]] && ! after "$version" "${latest#v}"; then die "$tag does not come after $latest, the latest release."; fi
# The section must say what the release brings.
awk '$0 == "## [Unreleased]" { open = 1; next }
  open && /^## / { exit }
  open && NF { found = 1; exit }
  END { exit !found }' CHANGELOG.md ||
  die "CHANGELOG.md's [Unreleased] section is empty, or missing: say what $tag brings first."

for file in package.json apps/*/package.json; do
  awk -v version="$version" '
    !done && /^  "version": "[^"]*",$/ { print "  \"version\": \"" version "\","; done = 1; next }
    { print }
    END { exit !done }' "$file" >"$file.new" || {
    rm -f "$file.new"
    git checkout -- .
    die "$file has no \"version\" line to set."
  }
  mv "$file.new" "$file"
done
awk -v heading="## [$version] - $(date +%Y-%m-%d)" '
  $0 == "## [Unreleased]" && !done { print; print ""; print heading; done = 1; next }
  { print }' CHANGELOG.md >CHANGELOG.md.new
mv CHANGELOG.md.new CHANGELOG.md

git add package.json apps/*/package.json CHANGELOG.md
git commit --quiet -m "Release $tag"
git tag -a "$tag" -m "Zillsh $tag"
printf 'Made the commit "Release %s" on main and the tag %s, here only. Push both with:\n\n' "$tag" "$tag"
printf '  git push --atomic origin main %s\n' "$tag"
