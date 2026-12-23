# The runtime image

What every pod and Job of an Odoo instance in a cluster runs ([decision 0017](../decisions/0017-instances-in-a-cluster.md)): `herawais/zillsh-odoo`, tagged with Zillsh's version, for amd64 and arm64. Platform writes this contract; the engine reads it.

The image holds the tools and Zillsh's scripts, and no Odoo source. An instance's code comes as a **release**: one archive on the instance's volume, which each pod unpacks to its own disk.

- **Source:** `infra/docker/odoo.Dockerfile` and `infra/docker/odoo/`. **Test:** `infra/docker/odoo-test.sh`, which runs each script as a pod would.
- **Base:** Ubuntu 26.04, with what [a server gets](server-layout.md): the same Python versions, wkhtmltopdf, uv, rclone, libraries and compiler. Also Postgres 18's client tools, Nginx, git, ssh and zstd.

## How a pod runs it

- **User:** `1000:1000`, named `odoo`. The image fits the `restricted` standard: `runAsNonRoot`, no capabilities, no privilege escalation, `readOnlyRootFilesystem: true`.
- **`/tmp`** must be an `emptyDir` in every container, one of its own. It is also `HOME`.
- **Scripts** are in `/opt/zillsh/bin/` and take no arguments, `check-storage` apart. `Command` below is the container's `command`.

| Path | What to mount | In |
|---|---|---|
| `/release` | An `emptyDir`: the pod's own copy of the release. Shared by `fetch` and `build`; by `unpack` and the containers after it, read-only for these | all but `nginx`, `check-storage` |
| `/releases` | The volume's folder `releases`. Read-only but for `build` | `build`, `unpack` |
| `/data` | The volume's folder `data`: Odoo's filestore and sessions | `database`, `run` |
| `/run/zillsh/input` | A ConfigMap with `fetch.json`, `build.json`, `database.json`, as needed | `fetch`, `build`, `database` |
| `/run/zillsh/keys` | A Secret: one entry per repository with a deploy key, named by the repository's id | `fetch` only |
| `/run/zillsh/odoo` | A Secret with `odoo.conf` | `database`, `run` |
| `/run/zillsh/admin` | A Secret with `password`, the new database's admin password | `database`, to create |
| `/etc/nginx/conf.d` | A ConfigMap with the instance's sites, `*.conf` | `nginx` |
| `/volume` | The whole volume | `check-storage`, and the step that makes the folders |

**The volume's folders:** before the first `build`, a container with the whole volume at `/volume` runs `mkdir -p /volume/data /volume/releases`. Kubernetes would make a missing `subPath` as root, and Odoo couldn't write to it. User 1000 must be able to write to the volume's top folder; NFS ignores a pod's `fsGroup`.

**Memory:** files a container writes count against its limit until they are on disk, so `unpack` was killed at 400 MiB in T-128. Give `unpack` 1 GiB and `build` 2 GiB; the second is an estimate.

## What a script prints

- **Its log,** on standard output and standard error. A step starts with a line `TASK [<name>] ***`, as Ansible's do.
- **Its result,** on success: the last line, `ZILLSH-RESULT ` and one JSON object. Leave this line out of the run's log. It may be long: a repository's `requirements.txt` is up to 64 KB. Read it as data from the instance: `build` runs the instance's own code, which could print such a line too, so take the last one and check its shape.
- **Its failure:** the last line, `Zillsh: <message>`, one line, for the user.

| Exit code | Meaning |
|---|---|
| 0 | Done |
| 1 | Failed, for the reason in the last line |
| 2 | The input breaks this contract: a bug in the engine |
| 137 | Killed, most often for memory. There is no last line |

No script prints a secret or passes one as an argument.

## fetch

`/opt/zillsh/bin/fetch`, into an empty `/release`. It fetches Odoo's source and every repository, and runs none of their code. **It is the only container that may mount the deploy keys,** and its `/tmp`, where it copies them for ssh, should be in memory (`medium: Memory`).

`fetch.json`:

| Field | Example | Meaning |
|---|---|---|
| `odoo_version` | `"17.0"` | One of the supported versions |
| `odoo_commit` | `""` or a full SHA | Optional. Empty: the branch's newest commit. To build again with the same Odoo, pass the last result's |
| `odoo_repo` | `"git://mirror/odoo.git"` | Optional, for development: in place of `https://github.com/odoo/odoo.git` |
| `repositories` | | As `zill_repositories` of [`instance_deploy`](playbook-contract.md#instance_deploy), in the same order, without `deploy_key`: `id`, `url`, `branch`, `commit`, `kind` |
| `known_hosts` | | Optional: the last result's `known_hosts`. A git host's key is accepted on first contact and checked from then on, if the engine keeps this |

Result:

| Field | Meaning |
|---|---|
| `odoo_version`, `odoo_commit` | What was fetched |
| `repositories` | One object per repository, in the input's order: `id`, `kind`, `commit`, `commit_message`, `modules`, `requirements`, as `instance_deploy` reports them. A `requirements.txt` that links to a file outside the repository is reported as `""` |
| `duplicates` | As `instance_deploy` reports them |
| `addons_paths` | The folders of the addons path, as pods have them. For display: the scripts set it themselves |
| `known_hosts` | To keep for the next run |

Messages: `Could not read repository <url>: <git's error>` for each one, `Repository <url> has no commit <commit>`, `Could not check out repository <url>: …`, `Could not fetch Odoo <version> from <url>: …`.

## build

`/opt/zillsh/bin/build`, after `fetch` in the same pod, with the same `/release`. It installs the Python packages, compiles bytecode, and packs `/releases/<release>.tar.zst`. It runs code from the packages, so it gets no key and no password.

The archive has no `.git`, and no browser tests (`static/tests`) of Odoo's own or Enterprise's modules. Python tests stay, since some modules import theirs or read files of them when Odoo runs. It gets its name only once complete; a build that fails leaves the other releases as they were. Run one build at a time for an instance.

`build.json`:

| Field | Example | Meaning |
|---|---|---|
| `release` | `"b7k2m9qa"` | The new release's name: letters, digits, `-` and `_` |
| `requirements` | `"phonenumbers==8.13.40\n"` | Optional: the instance's own Python requirements, already checked. Changing them needs a new release |
| `keep` | `["a1"]` | Optional: after success, every release but these and the new one is deleted. Pass the running one. Without `keep`, nothing is deleted |

Result: `release`; `arch`, `amd64` or `arm64`, the only processor it runs on (the node label `kubernetes.io/arch`); `size` and `unpacked_size` in bytes; `deleted`, the names deleted.

pip's and uv's own variables work, such as `PIP_INDEX_URL` and `UV_DEFAULT_INDEX` for a package mirror.

## unpack

`/opt/zillsh/bin/unpack`, with `ZILL_RELEASE` naming the release: the first step of every pod that runs Odoo. It empties `/release` first, so it may run again. It fails when the release is missing or was built for another processor. No result line.

## database

`/opt/zillsh/bin/database`, after `unpack`, **while the instance's Odoo is stopped**. It works on `odoo.conf`'s `db_name`, which must exist: the engine creates the database, empty and owned by the instance's role.

`database.json`:

| Field | Example | Meaning |
|---|---|---|
| `create` | `{"language": "fr_FR", "country": "BE", "demo": false}` | Optional: fill the empty database, as `zill_database: create` does. `country` may be `""`. The admin password comes from its file, taken whole, a final line break included |
| `upgrade` | `"none"`, `"all"` or `["sale_custom"]` | Optional, `none`: as `zill_upgrade` |

Result: `database`, `created` or `kept`; `duplicates` and `skipped_upgrades`, as `instance_deploy` reports them.

`create` refuses a database that has tables. After a failed one, drop the database, create it again, and run it again.

## run

`/opt/zillsh/bin/run`, after `unpack`: Odoo, as the container's one process, stopped by SIGTERM. It is ready when `/web/login` answers on `http_port`. It is the image's default command.

**`odoo.conf`** is the engine's, `[options]` first, without `addons_path`: a release brings its own, and the scripts add it, with `/opt/zillsh/addons` first when the file has `zillsh_login_public_key`. A file that has `addons_path` too stops Odoo from starting. In a pod, unlike on a server:

```ini
db_host = <the Postgres cluster's service>
db_user = <the role>
db_password = <its password; or leave it out and set PGPASSWORD>
http_interface = 0.0.0.0
http_port = 8069
gevent_port = 8072
data_dir = /data
```

The role needs CONNECT on the database `postgres` too, which Odoo opens at start and uses for live messages.

## nginx

`/opt/zillsh/bin/nginx`: Nginx with the sites in `/etc/nginx/conf.d`, on a port from 1024 up. Its `resolver` is already set to the pod's own, answers kept for 2 seconds, so an `upstream` with a `zone` can use `server <headless service>:8069 resolve`, with the Service's full name (`….svc.cluster.local`): Nginx doesn't read search domains. The stopped page is `/opt/zillsh/www/zillsh-stopped.html`. To load changed sites, start a new pod.

## check-storage

`/opt/zillsh/bin/check-storage a b` in one pod and `/opt/zillsh/bin/check-storage b a` in another, at the same time, with one new, empty volume at `/volume`. Each writes 8 MB, reads the other's, then both take one `flock` 20 times, trying again every 50 ms as `zillsh_login` does. A pod waits `ZILL_CHECK_WAIT` seconds, 300 by default, for the other to appear.

Result:

| Field | Meaning |
|---|---|
| `write_ms`, `read_ms` | The time to write 8 MB to disk, and to read the other pod's |
| `lock_error` | `null`, or why file locks don't work here. The script still exits 0: only login links need them |
| `lock_wait_ms`, `lock_wait_max_ms` | The median and longest wait for the lock, `null` with an error. The other pod holds it for 100 ms at a time, so up to about 200 ms is a good lock. `zillsh_login` gives up after 10 seconds |

It fails, exit 1, when the other pod's file never appears or reads back different.

## Changing the image

- **Releases outlive images.** After Zillsh is updated, an instance's pods run the new image with the release built on the old one. A release holds compiled packages and links to `/opt/zillsh/python/cpython-<X.Y>-linux-<cpu>-gnu`. A newer patch version of Python keeps both working. A new Ubuntu release, or another Python minor version for an Odoo version, does not: every instance then needs a new build.
- **Versions pinned twice** name each other in comments: here and in the Ansible roles. Change both.
- **Emulation:** a release builds the arm64 image on amd64. The image's own processor may only install packages; anything that compiles runs on the builder's (`--platform=$BUILDPLATFORM`).
