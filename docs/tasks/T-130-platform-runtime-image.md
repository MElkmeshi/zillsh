---
id: T-130
title: The runtime image for instances in the cluster
area: platform
status: done
depends_on: [T-129]
---

# T-130: The runtime image for instances in the cluster

## Goal

One image, `herawais/zillsh-odoo`, that every instance's pods and Jobs in the cluster run ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 11 to 14 and 17). It holds the tools and Zillsh's scripts, and no Odoo source.

## Context

- T-128's throwaway image and scripts: `git show platform/T-128-cluster-instance-test:infra/docker/cluster-test/runtime/bin/build-release` and its neighbours. A starting point, not code to copy unread.
- What a server gets: `infra/ansible/roles/odoo_deps`, `odoo_source` and `odoo_instance`, with their pinned versions, and `docs/architecture/server-layout.md`. The image follows them; where a version is pinned twice, a comment in each place names the other.
- `infra/docker/api.Dockerfile` and `web.Dockerfile`; `.github/workflows/release-images.yml`.

## Deliverables

1. `infra/docker/odoo.Dockerfile`: the system libraries, a compiler, the Python versions of Odoo 16.0 to 19.0, wkhtmltopdf, rclone, Postgres 18's client tools, Nginx, git, ssh, zstd and `zillsh_login`, copied from the ansible role so there is one source. It runs as a fixed non-root user with a read-only root filesystem.
2. Scripts in it, each one step of a run. They take their input from files and environment variables, never a secret as an argument:
   - **fetch**: Odoo's source and each repository at its commit, with its deploy key; reports each commit, its message and its `requirements.txt`, as `instance_deploy` does.
   - **build**: the Python packages, the instance's own `requirements.txt` included, bytecode, then one zstd archive without `.git` and tests, put in place under its final name only when complete. It sees no deploy key.
   - **database**: create a database (language, country, demo data, admin password), and upgrade the modules asked for, with the duplicates and skipped upgrades `instance_deploy` reports. The admin password comes from a file.
   - **unpack** and **run**: a pod's start. Run Odoo from the unpacked release.
   - **check-storage**: used when the cluster is added: writes, reads, and times a contended `flock` between two pods.
3. `docs/architecture/runtime-image.md`, a contract written by platform and read by engine: each script, its inputs, its result and its exit codes; the paths a pod mounts; the user id. Add it to the root `AGENTS.md`'s contracts and documentation tables.
4. The release workflow builds and pushes it for amd64 and arm64, before the chart. The rclone, `uv`, wkhtmltopdf and other downloads are checked against pinned checksums.
5. A test script, run in containers with nothing on the host: for 17.0, fetch from the `mirror`, build with one small repository and one extra package, create a database in the stack's Postgres, start Odoo, get `/web/login`. For 16.0, 18.0 and 19.0, check that each version's Python starts and that its heavier packages install.

## Rules

- **Emulation:** v0.16.0's release failed because a build step crashed under QEMU. Keep what runs emulated to `apt` and unpacking. Never compile anything for the other processor.
- Repositories and `requirements.txt` are untrusted: they run only as the non-root user, and never beside a deploy key.
- Nothing is pushed to Docker Hub, and no login to it.

## Acceptance criteria

1. The test script passes for arm64 from nothing. The amd64 image builds, and its Python versions, wkhtmltopdf and Nginx start.
2. No deploy key or password shows in any script's output, process arguments or image layer.
3. Notes give the image's size, and the time and size of a release.

## Out of scope

- Kubernetes manifests (T-133), the chart (T-131), backups and restores (M32).

## Notes

Done on 2026-12-23, on an arm64 Mac.

**One thing differs from the task: Python tests stay in the archive.** Only `.git` and Odoo's and Enterprise's browser tests (`static/tests`) are left out. With the Python tests gone, 16.0's `l10n_ar_website_sale` didn't install: its `__init__.py` imports its tests, and those import `account_payment`'s. `l10n_sa_edi` reads files in its `tests` folder while Odoo runs. A user's repository can import Odoo's tests in the same way. They cost about 6 MB packed, 29 MB unpacked (16.0). Decision 0017's point 13 says "without tests", so the owner should know.

### Results

1. **Passed.** `infra/docker/odoo-test.sh`, all checks, in about 4 minutes with the downloads already cached. The first image build took 1 min 54 s. `odoo-test.sh amd64`: the image builds, and Python 3.10 and 3.12, wkhtmltopdf (it makes a PDF) and Nginx start, under an emulator. uv crashes under that emulator, so it was not started for amd64.
2. **Passed.** The deploy key, the admin password and the database password are in no output and in no process's arguments (sampled about five times a second), and the key is in no file of the release or the volume. The image is built before any of them exist.
3. **Numbers:**

| What | Result |
|---|---|
| Image, to download | 518 MB for arm64, 536 MB for amd64. 1.32 GB on disk |
| Both processors in one build, arm64 host | 6 min 34 s |
| 17.0's release, with one repository and one package | 218 MB, 1.41 GB on disk once unpacked |
| 16.0, 18.0, 19.0, Odoo alone | 192, 225 and 250 MB |
| fetch, 17.0 | 9 s from the mirror. From GitHub, 16.0 to 19.0: 97 to 190 s, some of them at the same time |
| build, 17.0 | 167 to 192 s with three other builds beside it |
| unpack | 2 to 4 s |
| create a database | 7 to 13 s |

Beyond the task, by hand: 16.0, 18.0 and 19.0 with their full source from GitHub. Each created its database with demo data, installed `website`, `account`, `sale_management`, `stock` and `l10n_sa_edi` (18.0 without the last), and answered `/web/login` with 2 workers. 18.0 ran before the change about tests. 16.0's final run also installed the modules named above.

### Choices

- **Ubuntu 26.04** as the base: its own Postgres is 18, and its Nginx 1.28 can follow a Service's addresses (`resolve`). 24.04's can't do either.
- **`addons_path` belongs to the release,** not to the engine's `odoo.conf`: the scripts add it, so going back to the previous release needs no other `odoo.conf`.
- **A second start script, `nginx`,** and an `nginx.conf`: Nginx has to run without root and write only to `/tmp`, and only the pod knows its DNS server.
- **`fetch` doesn't read a `requirements.txt` that links outside its repository:** it runs beside the deploy keys, and a repository could link to one to have it reported.

### For the next tasks

- **T-131:** `docker build -f infra/docker/odoo.Dockerfile .` from the root. User 1000 must be able to write to the volume's top folder.
- **T-133:** every build fetches Odoo again, 1.5 to 3 minutes from GitHub here, where a server clones it once per version. To avoid it, `fetch` could take Odoo from the previous release when the commit is the same. It is not built.
- **T-133:** a settings change that touches the Python requirements needs a new release: `fetch` and `build` again, with the same commits.
- **T-133:** a failed `create` leaves tables behind. Delete the `Database` and make it again before the next try.
- **The owner:** the Docker Hub repository `herawais/zillsh-odoo` must exist, and the token must be able to push to it, before the next release tag, whatever it brings: the workflow pushes this image before the chart, and stops if it can't.

### Not checked

- The release workflow itself, which builds arm64 on amd64. Here it was the other way round. Python's part runs on the builder's own processor in both.
- An amd64 image on a real amd64 machine, and a release built on amd64.
- The scripts in Kubernetes, `check-storage` between two nodes or over NFS, and its answer where locks fail.
- `build`'s memory use: the 2 GiB in the contract is an estimate.
