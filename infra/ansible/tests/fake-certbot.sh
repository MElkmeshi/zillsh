#!/bin/sh
# A fake certbot for the dev test server, whose zill.test names resolve nowhere, so
# Let's Encrypt can't check them. Installed as /usr/local/bin/certbot, ahead of the
# real one on PATH, it issues self-signed certificates, 90 days, in certbot's layout
# for the names on an allow list, and fails the others as Let's Encrypt fails a name
# that isn't in DNS. It logs each certificate it makes with the challenge used: over
# HTTP, or through Cloudflare's DNS. See "Fake certbot" in infra/ansible/AGENTS.md.
#
#   fake-certbot.sh install [<name>...]   install it, allowing these names only, with an empty log
#   fake-certbot.sh allow [<name>...]     allow these names only (none: fail every name)
#   fake-certbot.sh log                   print its log, a line per certificate made:
#                                         issued|renewed <name> by http|dns-cloudflare
#   fake-certbot.sh uninstall             remove it, its allow list and its log: the real certbot is back
#
# Runs in the dev and e2e services, like sample-addons.sh: it needs sh, ssh, base64 and
# tr, and reaches the test server as ubuntu with the dev key. Certificates it issued
# stay when it is uninstalled.
#
# On the test server this same file is the fake certbot, run as root, with openssl:
#   certbot certonly --cert-name=<name> [--domains=<name>] [--force-renewal] [other options, ignored]
#   certbot certonly --dns-cloudflare --dns-cloudflare-credentials <file> --cert-name=<name> [...]
#   certbot renew --cert-name=<name> [--force-renewal]
#   certbot delete --cert-name=<name>
# Like certbot, it keeps each certificate's renewal settings in its renewal file:
# certonly rewrites them from its command line (the authenticator, nginx or
# dns-cloudflare, and its options, the deploy hook, and autorenew = False with
# --no-autorenew), and renew reuses them.
set -eu

le=/etc/letsencrypt
allow_list=/etc/zillsh-test/certbot-allow
log=/etc/zillsh-test/certbot.log

# --- On the test server: the fake certbot --------------------------------------------

# Fails like certbot: the message on standard error, exit 1.
refuse() {
  echo "$1" >&2
  exit 1
}

# The dns-cloudflare plugin's credentials file must be root's, mode 0600, in a folder
# that is root's, mode 0700, and hold a dns_cloudflare_api_token line.
check_credentials() {
  [ -n "$credentials" ] || refuse "Zillsh's fake certbot: --dns-cloudflare needs --dns-cloudflare-credentials"
  [ -f "$credentials" ] || refuse "File not found: $credentials"
  found=$(stat -c '%U %a' "$credentials")
  [ "$found" = 'root 600' ] ||
    refuse "Zillsh's fake certbot: $credentials must be root's with mode 0600, not $found"
  found=$(stat -c '%U %a' "$(dirname "$credentials")")
  [ "$found" = 'root 700' ] ||
    refuse "Zillsh's fake certbot: the folder of $credentials must be root's with mode 0700, not $found"
  grep -q '^dns_cloudflare_api_token *= *[^ ]' "$credentials" ||
    refuse "Zillsh's fake certbot: $credentials has no dns_cloudflare_api_token line"
}

# The renewal settings certonly writes from its command line, as certbot's
# update_configuration keeps only the options the command line set.
settings() {
  if [ "$challenge" = http ]; then
    printf '%s\n' 'authenticator = nginx' 'installer = nginx'
    [ -z "$hook" ] || printf 'renew_hook = %s\n' "$hook"
  else
    printf '%s\n' 'authenticator = dns-cloudflare' "dns_cloudflare_credentials = $credentials"
  fi
  $autorenew || echo 'autorenew = False'
}

# A renewal setting of $params, the stored ones.
stored() {
  printf '%s\n' "$params" | sed -n "s/^$1 = //p"
}

# Issues a certificate for $1 if the allow list names it, else fails like certbot,
# with $params as its renewal settings. Logs it as $2, issued or renewed, by the
# challenge used.
issue() {
  [ "$challenge" = http ] || check_credentials
  if ! grep -qxF "$1" "$allow_list" 2>/dev/null; then
    if [ "$challenge" = http ]; then
      authenticator=nginx record="A for $1"
      hint='The Certificate Authority failed to verify the temporary nginx configuration changes made by Certbot. Ensure the listed domains point to this nginx server and that it is accessible from the internet.'
    else
      authenticator=dns-cloudflare record="TXT for _acme-challenge.$1"
      hint='The Certificate Authority failed to verify the DNS TXT records created by --dns-cloudflare. Ensure the above domains are hosted by this DNS provider, or try increasing --dns-cloudflare-propagation-seconds (currently 10 seconds).'
    fi
    cat >&2 <<EOF

Certbot failed to authenticate some domains (authenticator: $authenticator). The Certificate Authority reported these problems:
  Domain: $1
  Type:   dns
  Detail: DNS problem: NXDOMAIN looking up $record - check that a DNS record exists for this domain

Hint: $hint

Some challenges have failed.
Ask for help or search for solutions at https://community.letsencrypt.org. See the logfile /var/log/letsencrypt/letsencrypt.log or re-run Certbot with -v for more details.
EOF
    exit 1
  fi
  live=$le/live/$1
  mkdir -p "$live" "$le/renewal"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 90 \
    -subj "/CN=$1" -addext "subjectAltName=DNS:$1" \
    -keyout "$live/privkey.pem.new" -out "$live/cert.pem.new" 2>/dev/null
  chmod 600 "$live/privkey.pem.new"
  mv "$live/privkey.pem.new" "$live/privkey.pem"
  mv "$live/cert.pem.new" "$live/cert.pem"
  cp "$live/cert.pem" "$live/chain.pem"
  cp "$live/cert.pem" "$live/fullchain.pem"
  {
    printf '%s\n' "# Zillsh's fake certbot, for tests" "cert = $live/cert.pem" "privkey = $live/privkey.pem" \
      "chain = $live/chain.pem" "fullchain = $live/fullchain.pem" '' '[renewalparams]'
    [ -z "$params" ] || printf '%s\n' "$params"
  } >"$le/renewal/$1.conf"
  printf '%s %s by %s\n' "$2" "$1" "$challenge" >>"$log"
  echo 'Successfully received certificate.'
  echo "Certificate is saved at: $live/fullchain.pem"
}

if [ "$(basename "$0")" = certbot ]; then
  command= name= domain= force=false challenge=http credentials= hook= autorenew=true params=
  dns=false
  while [ $# -gt 0 ]; do
    case $1 in
      --cert-name=*) name=${1#*=} ;;
      --cert-name) shift; name=${1:-} ;;
      --domains=* | -d=*) domain=${domain:-${1#*=}} ;;
      --domains | -d) shift; domain=${domain:-${1:-}} ;;
      --force-renewal) force=true ;;
      --dns-cloudflare) challenge=dns-cloudflare dns=true ;;
      --dns-cloudflare-credentials=*) credentials=${1#*=} ;;
      --dns-cloudflare-credentials) shift; credentials=${1:-} ;;
      --deploy-hook=*) hook=${1#*=} ;;
      --deploy-hook) shift; hook=${1:-} ;;
      --no-autorenew) autorenew=false ;;
      -*) ;;
      *) command=${command:-$1} ;;
    esac
    [ $# -eq 0 ] || shift
  done
  name=${name:-$domain}
  echo "Saving debug log to /var/log/letsencrypt/letsencrypt.log" >&2
  [ -n "$name" ] || { echo "Zillsh's fake certbot needs --cert-name or --domains" >&2; exit 2; }
  case $command in
    certonly)
      params=$(settings)
      if [ ! -f "$le/renewal/$name.conf" ]; then
        echo "Requesting a certificate for $name" >&2
        issue "$name" issued
      elif $force; then
        echo "Renewing an existing certificate for $name" >&2
        issue "$name" renewed
      else
        echo 'Certificate not yet due for renewal; no action taken.'
      fi
      ;;
    renew)
      [ -f "$le/renewal/$name.conf" ] || { echo "No certificate found with name $name." >&2; exit 1; }
      echo "Processing $le/renewal/$name.conf" >&2
      if ! $force; then
        echo 'Certificate not yet due for renewal'
        exit 0
      fi
      # The stored authenticator and credentials, unless the command line names them.
      params=$(sed -n '/^\[renewalparams\]$/,$p' "$le/renewal/$name.conf" | sed 1d)
      $dns || [ "$(stored authenticator)" != dns-cloudflare ] || challenge=dns-cloudflare
      credentials=${credentials:-$(stored dns_cloudflare_credentials)}
      echo "Renewing an existing certificate for $name" >&2
      issue "$name" renewed
      ;;
    delete)
      [ -f "$le/renewal/$name.conf" ] ||
        { echo "No certificate found with name $name (expected $le/renewal/$name.conf)." >&2; exit 1; }
      rm -rf "$le/live/$name" "$le/archive/$name" "$le/renewal/$name.conf"
      echo "Deleted all files relating to certificate $name."
      ;;
    *)
      echo "Zillsh's fake certbot does not do ${command:-nothing}: only certonly, renew and delete" >&2
      exit 2
      ;;
  esac
  exit 0
fi

# --- In the dev or e2e service: install, allow, log, uninstall -----------------------

usage='usage: fake-certbot.sh install [<name>...] | allow [<name>...] | log | uninstall'
case ${1:-} in
  install | allow) ;;
  log | uninstall) [ $# -eq 1 ] ;;
  *) false ;;
esac || { echo "$usage" >&2; exit 2; }
for arg in "$@"; do
  case $arg in '' | *[!a-z0-9.-]*) echo "not a lowercase host name: $arg" >&2; exit 2 ;; esac
done

self=$(base64 <"$0" | tr -d '\n')
{
  printf 'set -- %s\n' "$*" # names hold only a-z, 0-9, . and -
  printf "self='%s'\n" "$self"
  cat <<'REMOTE'
set -eu
allow_list=/etc/zillsh-test/certbot-allow
log=/etc/zillsh-test/certbot.log
command=$1
shift
case $command in
  install)
    printf %s "$self" | base64 -d >/usr/local/bin/certbot.new
    chmod 0755 /usr/local/bin/certbot.new
    mv /usr/local/bin/certbot.new /usr/local/bin/certbot
    install -d -m 0755 /etc/zillsh-test
    printf '%s\n' "$@" | grep . >"$allow_list" || true
    : >"$log"
    ;;
  allow)
    [ -x /usr/local/bin/certbot ] || { echo 'install the fake certbot first' >&2; exit 1; }
    printf '%s\n' "$@" | grep . >"$allow_list" || true
    ;;
  log)
    [ -x /usr/local/bin/certbot ] || { echo 'install the fake certbot first' >&2; exit 1; }
    cat "$log" 2>/dev/null || true
    ;;
  uninstall)
    rm -f /usr/local/bin/certbot
    rm -rf /etc/zillsh-test
    ;;
esac
REMOTE
} | ssh -i "${ZILL_TESTSERVER_KEY:-/keys/id_ed25519}" -o BatchMode=yes \
  -o UserKnownHostsFile=/keys/known_hosts -o StrictHostKeyChecking=yes \
  ubuntu@testserver sudo sh -s
