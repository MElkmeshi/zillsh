#!/bin/sh
# Starts the mirror service (T-095): git daemon for Odoo's code, nginx for the rest.
# Development only; see mirror.Dockerfile.
set -eu

mkdir -p /cache/nginx /cache/git
chown nginx:nginx /cache/nginx

# git daemon serves only repositories that exist, so the empty one is made here; the
# access hook fills it on the first request, and refreshes it once a day after that.
[ -d /cache/git/odoo.git ] || git init --quiet --bare /cache/git/odoo.git

git daemon --reuseaddr --export-all --informative-errors --verbose \
  --base-path=/cache/git --access-hook=/usr/local/bin/zillsh-odoo-refresh /cache/git &

exec nginx -g 'daemon off;'
