#!/bin/sh
# git daemon's access hook (T-095): runs before each request for Odoo's code, and first
# fetches from GitHub when a version in ODOO_VERSIONS is missing or the last fetch is a
# day old. Only the newest commit of each version is kept, as the test server clones it.
# Arguments, from git daemon: service, repository path, host, canonical host, IP, port.
# A line on standard output is what the client sees when this refuses the request.
set -eu

# git daemon throws a hook's standard error away: send it to the container's log.
exec 2>/proc/1/fd/2
cd "$2"
# One fetch at a time, also across stacks sharing the cache: the others wait, then serve.
exec 9>zillsh-fetch.lock
flock 9

missing=
for version in $ODOO_VERSIONS; do
  git show-ref --quiet --verify "refs/heads/$version" || missing="$missing $version"
done
if [ -z "$missing" ] && [ -n "$(find zillsh-fetched -mmin -1440 2>/dev/null)" ]; then
  exit 0
fi

refspecs=
for version in $ODOO_VERSIONS; do
  refspecs="$refspecs +refs/heads/$version:refs/heads/$version"
done
echo "Fetching Odoo $ODOO_VERSIONS from GitHub" >&2
# shellcheck disable=SC2086 # one refspec per word
if git fetch --quiet --depth 1 --no-tags https://github.com/odoo/odoo.git $refspecs >&2; then
  touch zillsh-fetched
  echo "Fetched Odoo $ODOO_VERSIONS from GitHub" >&2
  exit 0
fi

# GitHub can't be reached: yesterday's copy is still Odoo's code, a missing version isn't.
if [ -z "$missing" ]; then
  echo "Could not refresh Odoo from GitHub; serving the copy fetched $(date -r zillsh-fetched)" >&2
  exit 0
fi
echo "Zillsh's dev mirror could not fetch Odoo$missing from GitHub: see docker compose logs mirror"
exit 1
