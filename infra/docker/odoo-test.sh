#!/usr/bin/env bash
# The runtime image's test (T-130): infra/docker/odoo.Dockerfile and its scripts, run as
# docs/architecture/runtime-image.md says a pod runs them: not root, a read-only root
# filesystem, no capabilities. On the host, with Docker only:
#
#   infra/docker/odoo-test.sh          # builds the image, zillsh-odoo:<project>, and tests it
#   infra/docker/odoo-test.sh amd64    # builds the amd64 image and starts its programs
#
# Odoo 17.0 goes all the way to its login page: its source from the mirror, the sample
# repository from the test server with a deploy key, one more package, a database in the
# stack's postgres. For 16.0, 18.0 and 19.0, all the packages of Odoo's requirements.txt
# are installed and imported. It takes about four minutes, most of it compiling packages.
# It resets the test server's sample repository, starts postgres, mirror and testserver
# if they don't run, and removes what it made. ZILL_ODOO_TEST_KEEP=1 leaves its volumes.
# It runs with macOS's bash 3.2 too.

# The single-quoted scripts run inside a container, where they expand.
# shellcheck disable=SC2016
set -euo pipefail
cd "$(dirname "$0")/../.."

dc() { docker compose --progress quiet -f compose.dev.yml "$@"; }
project=$(dc config --format json | sed -n 's/^  "name": "\(.*\)",$/\1/p')
image=zillsh-odoo:$project
name=$project-odoo-test # of every container and volume it makes
failures=0
started=$SECONDS
out=$(mktemp -d)
watcher=

step() { printf '\n[%4ds] %s\n' $((SECONDS - started)) "$*"; }
pass() { printf '  ok    %s\n' "$*"; }
fail() {
  printf '  FAIL  %s\n' "$*"
  failures=$((failures + 1))
}
check() { # DESCRIPTION COMMAND…
  local what=$1
  shift
  if "$@"; then pass "$what"; else fail "$what"; fi
}
has() { grep -qE -- "$2" "$out/$1"; } # LOG PATTERN
absent() { ! grep -qF -- "$@"; }                # TEXT FILE…
finish() {
  printf '\n%s In %ds.\n' "$( ((failures)) && echo "$failures check(s) failed." || echo 'All checks passed.')" $((SECONDS - started))
  ((failures == 0))
}

if [[ ${1:-} == amd64 ]]; then
  step 'The amd64 image'
  # On an arm64 host, by an emulator: the builder container brings its own, so this asks
  # nothing of the host's Docker. The programs start in one more build step for the same
  # reason: all but uv, which crashes under that emulator. The builder's version is
  # release-images.yml's.
  trap 'docker buildx rm "$name" >/dev/null 2>&1 || true; rm -rf "$out"' EXIT
  docker buildx inspect "$name" >/dev/null 2>&1 ||
    docker buildx create --name "$name" --driver docker-container --driver-opt image=docker.io/moby/buildkit:v0.35.2 >/dev/null
  { cat infra/docker/odoo.Dockerfile - <<'E'; } | docker buildx build --builder "$name" --progress plain --platform linux/amd64 --target check -f - . >"$out/amd64" 2>&1 ||
FROM runtime AS check
RUN --network=none dpkg --print-architecture \
 && for version in 3.10 3.12; do "python$version" -c "import platform, ssl, sqlite3; print(platform.python_version(), platform.machine())" || exit 1; done \
 && wkhtmltopdf --version && echo '<h1>Zillsh</h1>' >/tmp/a.html && wkhtmltopdf -q /tmp/a.html /tmp/a.pdf && head -c 4 /tmp/a.pdf && echo \
 && { /opt/zillsh/bin/nginx & } && sleep 5 && kill "$(cat /tmp/nginx.pid)" && echo 'nginx ran' \
 && nginx -v && rclone version | head -1 && psql --version && gcc --version | head -1 && zstd --version
E
    { tail -40 "$out/amd64"; fail 'it builds and every program starts'; }
  for pattern in amd64 '3\.10\.[0-9]+ x86_64' '3\.12\.[0-9]+ x86_64' 'wkhtmltopdf .*patched qt' '%PDF' 'nginx ran' 'rclone v1' 'psql .*18\.' 'gcc '; do
    check "it says $pattern" has amd64 "^#[0-9]+ [0-9.]+ $pattern"
  done
  finish
  exit
fi

cleanup() {
  [[ -z $watcher ]] || kill "$watcher" 2>/dev/null || true
  docker ps -aq --filter "name=^$name-" | xargs docker rm -f >/dev/null 2>&1 || true
  if [[ ${ZILL_ODOO_TEST_KEEP:-} != 1 ]]; then
    docker volume ls -q --filter "name=^$name-" | xargs docker volume rm >/dev/null 2>&1 || true
    dc exec -T postgres psql -q -U zill -c "DROP DATABASE IF EXISTS odoo_test WITH (FORCE)" -c 'DROP ROLE IF EXISTS odoo_test' >/dev/null 2>&1 || true
  fi
  rm -rf "$out"
}
trap cleanup EXIT

# pod STEP VERSION ARG…: one container of an instance's pod. Its volumes: input-<version>
# holds what the engine gives (each step sees only its own folders of it), release-<version>
# is the pod's own disk, volume-<version> the instance's.
pod() {
  local step=$1 version=$2
  shift 2
  docker run --name "$name-$step-$version" --network "${project}_default" \
    --read-only --cap-drop ALL --security-opt no-new-privileges -v /tmp \
    -e PIP_INDEX_URL=http://mirror/pypi/simple/ -e PIP_TRUSTED_HOST=mirror -e UV_DEFAULT_INDEX=http://mirror/pypi/simple/ \
    -v "$name-release-$version:/release${release_mode:-}" "$@"
}
given() { echo "type=volume,src=$name-input-$1,dst=/run/zillsh/$2,volume-subpath=$2,readonly"; }          # VERSION FOLDER
shared() { echo "type=volume,src=$name-volume-$1,dst=/$2,volume-subpath=$2${3:+,$3}"; }                 # VERSION FOLDER [readonly]
write() { docker run --rm -i -v "$name-input-$1:/run/zillsh" --entrypoint sh "$image" -c 'cat >"/run/zillsh/$0"' "$2"; } # VERSION FILE

prepare() { # VERSION
  docker run --rm --user root -v "$name-input-$1:/in" -v "$name-volume-$1:/volume" "$image" \
    sh -c 'cd /in && mkdir -p input keys odoo admin sites && chown -R 1000:1000 /in && chmod 755 /volume && chown 1000:1000 /volume'
  docker run --rm -v "$name-volume-$1:/volume" "$image" mkdir -p /volume/data /volume/releases
}
fetch() { pod fetch "$1" --rm --mount "$(given "$1" input)" --mount "$(given "$1" keys)" "${@:2}" "$image" /opt/zillsh/bin/fetch; }
build() { pod build "$1" --rm --mount "$(given "$1" input)" --mount "$(shared "$1" releases)" "${@:2}" "$image" /opt/zillsh/bin/build; }

# Every process's arguments while a container runs, for the check that no secret is there.
watch_arguments() {
  while :; do
    docker ps -q --filter "name=^$name-" | while read -r id; do docker top "$id" -eo pid,args; done >>"$out/arguments" 2>/dev/null || true
    sleep 0.2
  done
}

step "The image, $image"
docker build --quiet -f infra/docker/odoo.Dockerfile -t "$image" . >/dev/null
docker image inspect "$image" --format '  {{.Architecture}}, {{.Size}} bytes'
cleanup_before=$(docker volume ls -q --filter "name=^$name-")
[[ -z $cleanup_before ]] || xargs docker volume rm >/dev/null <<<"$cleanup_before"

step 'The stack: postgres, mirror, testserver'
dc up -d --wait postgres mirror testserver
fixture() {
  docker run --rm --network "${project}_default" -v "$PWD/infra/ansible/tests:/tests:ro" -v "${project}_keys:/keys:ro" \
    -e ZILL_TESTSERVER_KEY=/keys/id_ed25519 "$image" /tests/sample-addons.sh "$@"
}
sample_commit=$(fixture publish)
for version in 16.0 17.0 18.0 19.0; do prepare "$version"; done
docker run --rm -v "$name-input-17.0:/in" "$image" ssh-keygen -q -t ed25519 -N '' -C odoo-test -f /in/deploy_key
docker run --rm -v "$name-input-17.0:/in" "$image" sh -c 'cp /in/deploy_key /in/keys/sample00; cp /in/deploy_key /in/keys/linked00'
key_line=$(docker run --rm -v "$name-input-17.0:/in" "$image" sed -n 3p /in/deploy_key)
password="pass'word \"\\ $RANDOM$RANDOM é"
db_password=db$RANDOM$RANDOM$RANDOM
watch_arguments &
watcher=$!

step 'fetch, 17.0'
# A repository whose requirements.txt is a link to a deploy key: it must not be read.
docker run --rm -v "$name-volume-17.0:/volume" "$image" sh -ec '
  git init -q -b main /volume/linked && cd /volume/linked && mkdir linked_module && echo "{\"name\": \"Linked\", \"depends\": [\"base\"]}" >linked_module/__manifest__.py
  touch linked_module/__init__.py && ln -s /run/zillsh/keys/linked00 requirements.txt && git add . && git -c user.name=t -c user.email=t@zill.test commit -qm Linked'
sample='{"id": "sample00", "url": "git@testserver:/srv/git/sample_addons.git", "branch": "main", "commit": "", "kind": "addons"}'
linked='{"id": "linked00", "url": "/volume/linked", "branch": "main", "commit": "", "kind": "enterprise"}'
write 17.0 input/fetch.json <<<"{\"odoo_version\": \"17.0\", \"odoo_repo\": \"git://mirror/odoo.git\", \"repositories\": [$linked, $sample]}"
status=0
fetch 17.0 -v "$name-volume-17.0:/volume:ro" >"$out/refused" 2>&1 || status=$?
check 'a key the git host refuses: exit 1' [ "$status" = 1 ]
check '…and the last line names the repository' grep -qE '^Zillsh: Could not read repository git@testserver:.*Permission denied' <(tail -1 "$out/refused")
docker run --rm -v "$name-release-17.0:/release" "$image" find /release -mindepth 1 -delete
fixture authorize "$(docker run --rm -v "$name-input-17.0:/in" "$image" cat /in/deploy_key.pub)"
now=$SECONDS
fetch 17.0 -v "$name-volume-17.0:/volume:ro" >"$out/fetch" 2>&1 || { cat "$out/fetch"; fail 'fetch'; finish; exit 1; }
echo "  fetched in $((SECONDS - now))s"
check 'the sample repository is at its commit' has fetch "ZILLSH-RESULT .*\"id\": \"sample00\", \"kind\": \"addons\", \"commit\": \"$sample_commit\", \"commit_message\": \"Add the sample module\", \"requirements\": \"tabulate==0.9.0\", \"modules\": \[\"zill_sample\"\]"
check 'a requirements.txt that links to a deploy key is not read' has fetch '"id": "linked00".*"commit_message": "Linked", "requirements": ""'
check 'Enterprise comes after the addons in the addons path' has fetch '"addons_paths": \["/release/repos/sample00", "/release/repos/linked00", "/release/odoo/odoo/addons", "/release/odoo/addons"\]'
check "the git host's key is reported" has fetch '"known_hosts": ".*ssh-ed25519'

step 'build, 17.0; and fetch and build the packages of 16.0, 18.0 and 19.0 beside it'
write 17.0 input/build.json <<<'{"release": "r1", "requirements": "# one more\nphonenumbers==8.13.40\n", "keep": ["r0"]}'
docker run --rm -v "$name-volume-17.0:/volume" "$image" touch /volume/releases/{r0,older}.tar.zst /volume/releases/r9.tar.zst.partial
packages() { # VERSION: only Odoo's requirements.txt, from GitHub, in a source of its own
  docker run --rm -v "$name-volume-$1:/volume" "$image" python3.12 -c '
import subprocess, sys, urllib.request
version = sys.argv[1]
subprocess.run(["git", "init", "-q", "-b", version, "/volume/odoo"], check=True)
urllib.request.urlretrieve("https://raw.githubusercontent.com/odoo/odoo/%s/requirements.txt" % version, "/volume/odoo/requirements.txt")
subprocess.run("cd /volume/odoo && git add . && git -c user.name=t -c user.email=t@zill.test commit -qm Odoo", shell=True, check=True)' "$1"
  write "$1" input/fetch.json <<<"{\"odoo_version\": \"$1\", \"odoo_repo\": \"/volume/odoo\", \"repositories\": []}"
  write "$1" input/build.json <<<'{"release": "r1"}'
  fetch "$1" -v "$name-volume-$1:/volume:ro" && build "$1" &&
    docker run --rm --read-only --tmpfs /tmp --network none -v "$name-release-$1:/release:ro" "$image" /release/venv/bin/python -c '
import sys, gevent, greenlet, ldap, lxml.etree, PIL.Image, psycopg2, reportlab, cryptography, werkzeug, zeep
print("imported with Python %d.%d" % sys.version_info[:2])'
}
now=$SECONDS
jobs=()
for version in 16.0 18.0 19.0; do
  { packages "$version" >"$out/build-$version" 2>&1; echo "  $version done after $((SECONDS - now))s"; } &
  jobs+=($!)
done
built=0
build 17.0 >"$out/build" 2>&1 || built=$?
echo "  17.0 built in $((SECONDS - now))s"
[[ $built == 0 ]] || tail -30 "$out/build"
check 'build ends well' [ "$built" = 0 ]
grep '^ZILLSH-RESULT' "$out/build" | sed 's/^/  /' || true
check 'it deletes the releases it was not told to keep' has build '"deleted": \["older"\]'
check 'the volume holds the kept release and the new one, nothing half-made' \
  [ "$(docker run --rm -v "$name-volume-17.0:/volume" "$image" ls /volume/releases | paste -sd ' ' -)" = 'r0.tar.zst r1.tar.zst' ]
check 'the release has no .git and no browser tests of Odoo' \
  [ -z "$(docker run --rm -v "$name-release-17.0:/release" "$image" sh -c 'find /release -name .git; find /release/odoo/addons /release/odoo/odoo/addons -path "*/static/tests"')" ]
for job in "${jobs[@]}"; do wait "$job" || true; done
for pair in 16.0:3.10 18.0:3.12 19.0:3.12; do
  version=${pair%:*}
  if has "build-$version" "^imported with Python ${pair#*:}\$"; then pass "$version: its packages install and load with Python ${pair#*:}"; else
    fail "$version: its packages install and load"
    tail -30 "$out/build-$version"
  fi
done

step 'database, 17.0'
dc exec -T postgres psql -q -U zill -v ON_ERROR_STOP=1 <<<"CREATE ROLE odoo_test LOGIN PASSWORD '$db_password'; CREATE DATABASE odoo_test OWNER odoo_test TEMPLATE template0 ENCODING 'UTF8'"
write 17.0 odoo/odoo.conf <<E
[options]
db_host = postgres
db_port = 5432
db_user = odoo_test
db_password = $db_password
db_name = odoo_test
dbfilter = ^odoo_test\$
list_db = False
admin_passwd = $db_password
proxy_mode = True
workers = 0
http_interface = 0.0.0.0
http_port = 8069
gevent_port = 8072
data_dir = /data
server_wide_modules = base,web,zillsh_login
zillsh_login_public_key = A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=
zillsh_instance_id = k3x9m2pa
E
printf %s "$password" | write 17.0 admin/password
database() {
  pod database 17.0 --rm --mount "$(given 17.0 input)" --mount "$(given 17.0 odoo)" --mount "$(given 17.0 admin)" \
    --mount "$(shared 17.0 data)" "$image" /opt/zillsh/bin/database
}
# Into the same volume the build used, as if it were the disk of a new pod.
unpack() { pod unpack 17.0 --rm --mount "$(shared 17.0 releases readonly)" -e ZILL_RELEASE="$1" "$image" /opt/zillsh/bin/unpack; }
status=0
unpack r5 >"$out/unpack" 2>&1 || status=$?
check 'unpack refuses a release that is not there' [ "$status:$(tail -1 "$out/unpack")" = "1:Zillsh: there is no release r5 on the instance's volume" ]
now=$SECONDS
unpack r1 >"$out/unpack" 2>&1 || cat "$out/unpack"
check "unpack, in $((SECONDS - now))s" has unpack '^Unpacked the release r1'
write 17.0 input/database.json <<<'{"create": {"language": "fr_FR", "country": "BE", "demo": false}, "upgrade": "none"}'
now=$SECONDS
database >"$out/create" 2>&1 || cat "$out/create"
check "create, in $((SECONDS - now))s" has create '^ZILLSH-RESULT \{"database": "created", "duplicates": \[\], "skipped_upgrades": \[\]\}'
status=0
database >"$out/again" 2>&1 || status=$?
check 'create refuses a database that is not empty' [ "$status:$(tail -1 "$out/again")" = "1:Zillsh: The database odoo_test is not empty, so Odoo's can't be created in it" ]
write 17.0 input/database.json <<<'{"upgrade": ["zill_sample", "base", "nope"]}'
database >"$out/upgrade" 2>&1 || cat "$out/upgrade"
check 'upgrade, and the modules that are not installed skipped' has upgrade '^ZILLSH-RESULT .*"kept".*"skipped_upgrades": \["zill_sample", "nope"\]'

step 'run, 17.0, behind Nginx'
write 17.0 sites/site.conf <<'E'
upstream odoo {
  zone odoo 64k;
  server odoo:8069 resolve;
}
server {
  listen 8080;
  location / {
    proxy_pass http://odoo;
    proxy_set_header X-Forwarded-Host $host;
  }
}
E
now=$SECONDS
release_mode=:ro pod run 17.0 -d --network-alias odoo --mount "$(given 17.0 odoo)" --mount "$(shared 17.0 data)" \
  "$image" >/dev/null
docker run -d --name "$name-nginx-17.0" --network "${project}_default" --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp \
  --mount "type=volume,src=$name-input-17.0,dst=/etc/nginx/conf.d,volume-subpath=sites,readonly" "$image" /opt/zillsh/bin/nginx >/dev/null
# Signs in and reads what database set. The password comes on standard input.
printf '%s' "$password" | docker run --rm -i --network "${project}_default" "$image" python3.12 -c '
import http.cookiejar, json, sys, time, urllib.request
base = "http://" + sys.argv[1] + ":8080"
browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
for _ in range(120):
    try:
        page = browser.open(base + "/web/login", timeout=20)
        break
    except OSError:
        time.sleep(0.5)
print("login page", page.status, "name=\"password\"" in page.read().decode(), flush=True)
def call(path, params):
    request = urllib.request.Request(base + path, json.dumps({"jsonrpc": "2.0", "params": params}).encode(), {"Content-Type": "application/json"})
    answer = json.load(browser.open(request, timeout=60))
    return answer.get("result", answer.get("error"))
user = call("/web/session/authenticate", {"db": "odoo_test", "login": "admin", "password": sys.stdin.read()})
print("signed in", user.get("uid"), user.get("user_context", {}).get("lang"), flush=True)
def read(model, method, *args):
    return call("/web/dataset/call_kw", {"model": model, "method": method, "args": args, "kwargs": {}})
print("country", read("res.company", "read", [1], ["country_id", "currency_id"]), flush=True)
read("ir.module.module", "update_list")
print("modules", sorted(m["name"] for m in read("ir.module.module", "search_read", [["name", "in", ["zill_sample", "linked_module"]]], ["name"])))
' "$name-nginx-17.0" >"$out/client" 2>&1 || true
echo "  answered and checked in $((SECONDS - now))s"
docker logs "$name-run-17.0" >"$out/run" 2>&1
check 'the login page answers through Nginx' has client '^login page 200 True'
check "the admin's password and language are set" has client '^signed in 2 fr_FR'
check "the company's country and currency are set" has client '^country .*Belgi.*EUR'
check "both repositories' modules are found" has client "^modules \['linked_module', 'zill_sample'\]"
check 'Odoo logged no error' eval '! has run " (ERROR|CRITICAL) "'
check 'wkhtmltopdf makes a PDF' \
  [ "$(docker exec "$name-run-17.0" sh -c 'echo "<h1>Zillsh</h1>" >/tmp/a.html && wkhtmltopdf -q /tmp/a.html /tmp/a.pdf && head -c 4 /tmp/a.pdf')" = '%PDF' ]
check "Odoo can't write to its release" eval '! docker exec "$name-run-17.0" touch /release/x 2>/dev/null'
now=$SECONDS
docker stop -t 30 "$name-run-17.0" >/dev/null
check "Odoo stops by itself when asked, in $((SECONDS - now))s" [ $((SECONDS - now)) -lt 20 ]

step 'check-storage, from two containers'
storage() {
  docker run --rm --name "$name-storage-$1" --read-only --cap-drop ALL --network none --tmpfs /tmp -v "$name-storage:/volume" \
    "$image" /opt/zillsh/bin/check-storage "$1" "$2"
}
storage a b >"$out/storage-a" 2>&1 &
other=$!
storage b a >"$out/storage-b" 2>&1 || true
wait "$other" || true
for pod in a b; do
  tail -1 "$out/storage-$pod" | sed 's/^/  /'
  check "pod $pod: reads, writes and locks" has "storage-$pod" '^ZILLSH-RESULT .*"lock_error": null'
done

step 'Secrets'
kill "$watcher"
wait "$watcher" 2>/dev/null || true
watcher=
check 'the watch saw the scripts run' eval 'has arguments bin/fetch && has arguments bin/build && has arguments bin/database && has arguments "git clone"'
for pair in "the deploy key:$key_line" "the admin password:$password" "the database password:$db_password"; do
  check "${pair%%:*} is in no output" absent "${pair#*:}" "$out"/[!a]* "$out/again"
  check "${pair%%:*} is in no process's arguments" absent "${pair#*:}" "$out/arguments"
done
check 'the deploy key is in no file of the release or the volume' \
  docker run --rm -v "$name-release-17.0:/release:ro" -v "$name-volume-17.0:/volume:ro" -e key="$key_line" "$image" sh -c '! grep -rqF -- "$key" /release /volume'
docker history --no-trunc "$image" >"$out/history"
check "nothing secret in the image's layers' commands" eval '! has history "PRIVATE KEY|[Pp]assword|[Tt]oken"'
finish
