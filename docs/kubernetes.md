# Zillsh on Kubernetes

A Helm chart installs Zillsh itself on a cluster: the API, the dashboard, and their Postgres and Redis ([decision 0016](decisions/0016-kubernetes.md)). Odoo still runs on the Ubuntu servers you add in the dashboard, which Zillsh manages over SSH. Zillsh gets no rights on the cluster.

## Requirements

- A Kubernetes cluster with amd64 or arm64 nodes, tested on 1.37, and `kubectl` with rights on one namespace.
- Helm 3.14 or later, or Helm 4.
- A default storage class, or one to name (`postgres.storageClass`, `redis.storageClass`).
- About 1 GB of memory: `api.resources`, `web.resources`, `postgres.resources` and `redis.resources` hold each pod's requests.
- An Ingress controller, or your own way to send traffic to the dashboard's Service.
- From the cluster, outgoing SSH to your servers, and HTTPS to Docker Hub and GitHub.

The pods meet the `restricted` [Pod Security Standard](https://kubernetes.io/docs/concepts/security/pod-security-standards/): no root, no added capability, a read-only file system, no service account token.

## 1. Create the Secret

The chart never makes keys or passwords: you create one Secret with them, and give the chart its name.

```sh
kubectl create namespace zillsh
(umask 077; cat > zillsh-secret.env <<EOF
ZILL_SECRET_KEY=$(openssl rand -base64 32)
POSTGRES_PASSWORD=$(openssl rand -hex 32)
REDIS_PASSWORD=$(openssl rand -hex 32)
EOF
)
kubectl -n zillsh create secret generic zillsh --from-env-file=zillsh-secret.env
```

**Now back up `zillsh-secret.env`** in a password manager or a vault, then delete the file. `ZILL_SECRET_KEY` encrypts every credential Zillsh stores: your servers' SSH keys, deploy keys, storage credentials. If you lose it, they can't be read again, and every server has to be given a new key by hand. Never change it either: the stored credentials stay encrypted with the old one.

| Key | |
|---|---|
| `ZILL_SECRET_KEY` | 32 bytes in base64, as `openssl rand -base64 32` prints. The API refuses anything else |
| `POSTGRES_PASSWORD` | For the chart's Postgres. Letters and digits only: it becomes part of a URL |
| `REDIS_PASSWORD` | For the chart's Redis. The same |
| `DATABASE_URL`, `REDIS_URL` | In place of those two, [your own Postgres and Redis](#your-own-postgres-and-redis) |

If you keep manifests in Git, put this Secret there only sealed or encrypted, or create it from your vault.

## 2. Install

```sh
helm install zillsh oci://registry-1.docker.io/herawais/zillsh --namespace zillsh \
  --set secretName=zillsh \
  --set publicUrl=https://zillsh.example.com \
  --set ingress.enabled=true
```

`--version X.Y.Z` installs a given [release](../CHANGELOG.md); the chart has Zillsh's version. On a first install, the API's pod may restart a few times until Postgres is up.

Then print the one-time link that creates the first account, valid for 24 hours. Running it again makes a new link and voids the old one:

```sh
kubectl -n zillsh exec deployment/zillsh-api -- node dist/cli.js setup-token
```

`publicUrl` is the address people and git providers use, with no path after the host. Without an Ingress, send it to the Service `zillsh-web`, port 80. To only try Zillsh from your own computer, install with `publicUrl=http://localhost:3000` and no Ingress, and run `kubectl -n zillsh port-forward service/zillsh-web 3000:80`.

The resources are named after the release: a release `prod` has `prod-api`, `prod-web` and so on.

### Values

Keep yours in a file, and give it with `--values`. [`values.yaml`](../infra/helm/zillsh/values.yaml) explains each. None is a secret.

| Value | Default | |
|---|---|---|
| `publicUrl` | required | Zillsh's address, `http(s)://host` |
| `secretName` | required | The Secret of step 1 |
| `updateCheck` | `true` | A daily check on GitHub for a newer release |
| `image.registry`, `image.tag`, `imagePullSecrets` | `docker.io/herawais`, the chart's release, none | Zillsh's images, for a registry of your own |
| `web.replicas` | `1` | The dashboard's pods. The API is always one |
| `api.resources`, `web.resources`, `postgres.resources`, `redis.resources` | requests, no limits | |
| `postgres.enabled`, `redis.enabled` | `true` | `false` for your own |
| `postgres.image`, `redis.image` | the versions Zillsh is tested with | For a registry of your own |
| `postgres.storage`, `redis.storage` | `10Gi`, `1Gi` | Set at the install |
| `postgres.storageClass`, `redis.storageClass` | the cluster's default | Set at the install |
| `ingress.enabled`, `ingress.className`, `ingress.annotations`, `ingress.tlsSecretName` | off | Below |

## HTTPS with cert-manager

With [cert-manager](https://cert-manager.io) and a `ClusterIssuer` in the cluster, here named `letsencrypt`:

```yaml
publicUrl: https://zillsh.example.com
secretName: zillsh
ingress:
  enabled: true
  className: nginx
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
  tlsSecretName: zillsh-tls
```

cert-manager puts the certificate in the Secret `zillsh-tls`. A certificate of your own goes there too, as a `kubernetes.io/tls` Secret. Use an `https://` address for anything but a trial: sign-in cookies are marked secure only then.

Live logs and the web shell are long responses of server-sent events, not WebSockets. Zillsh writes to each every 15 seconds and asks proxies not to buffer them. A controller or load balancer that ends every response after a fixed time needs a longer one.

## Your own Postgres and Redis

```yaml
postgres: { enabled: false }
redis: { enabled: false }
```

The Secret then holds `ZILL_SECRET_KEY` and the URLs, either or both:

- `DATABASE_URL=postgres://user:password@host:5432/database`: PostgreSQL 18, the version Zillsh is tested with. The role must own the database.
- `REDIS_URL=redis://:password@host:6379`: Redis 8, with `maxmemory-policy noeviction` and its data kept on disk, or queued runs may be lost. `rediss://` (TLS) isn't supported. A database other than 0 goes at the end, as `/1`.

Percent-encode special characters in the passwords.

## Upgrading

[Back up](#backing-up) first: a release's database migrations only go forward, so `helm rollback` to an older one is not a way back.

```sh
helm upgrade zillsh oci://registry-1.docker.io/herawais/zillsh --namespace zillsh \
  --version X.Y.Z --reset-then-reuse-values
```

`--reset-then-reuse-values` keeps your values and takes the new chart's defaults for the rest. The dashboard's About page shows this command when a newer release is out. There is no Update button on Kubernetes.

- **The API stops for a moment,** as its one pod is replaced. Runs in progress then fail, as on any restart: upgrade when nothing runs.
- **Migrations run when the new pod starts,** which has an hour for them. Don't use `--atomic` or `--rollback-on-failure`: they could replace the pod in the middle of a long one.

## Backing up

1. **The Secret,** once, as above.
2. **Zillsh's database.** It holds teams, servers, instances and their history. Redis holds only the queue.

```sh
kubectl -n zillsh exec zillsh-postgres-0 -- pg_dump -U zill -Fc zill > zillsh.dump
```

To restore it, with the Secret it was made under:

```sh
kubectl -n zillsh scale deployment/zillsh-api --replicas=0
kubectl -n zillsh wait --for=delete pod -l app.kubernetes.io/component=api --timeout=2m
kubectl -n zillsh exec zillsh-postgres-0 -- dropdb -U zill --maintenance-db=postgres zill
kubectl -n zillsh exec zillsh-postgres-0 -- createdb -U zill --maintenance-db=postgres zill
kubectl -n zillsh exec -i zillsh-postgres-0 -- pg_restore -U zill -d zill < zillsh.dump
kubectl -n zillsh scale deployment/zillsh-api --replicas=1
```

Odoo's own backups are set up in the dashboard and don't depend on this.

## Changing things later

- **The Postgres password.** Postgres reads `POSTGRES_PASSWORD` only when its volume is empty. If you change the Secret afterwards, Postgres keeps the old password, and the API can't log in once it restarts. Change both: `kubectl -n zillsh exec -it zillsh-postgres-0 -- psql -U zill -c '\password'` asks for the new one, then put the same one in the Secret and run `kubectl -n zillsh rollout restart deployment/zillsh-api`.
- **The Redis password.** Change the Secret, then `kubectl -n zillsh rollout restart statefulset/zillsh-redis deployment/zillsh-api`.
- **Any other change of the Secret** also needs a restart of the API.
- **A bigger volume.** Kubernetes refuses a changed `postgres.storage` or `redis.storage` on an installed release. If the storage class allows it, grow the claim itself: `kubectl -n zillsh patch pvc data-zillsh-postgres-0 -p '{"spec":{"resources":{"requests":{"storage":"20Gi"}}}}'`.

## Uninstalling

```sh
helm uninstall zillsh --namespace zillsh
```

This removes the pods and keeps the data: the volumes `data-zillsh-postgres-0` and `data-zillsh-redis-0`, and your Secret. Installing again under the same name takes them up. Your servers and their Odoo instances keep running. To delete Zillsh's data for good, which can't be undone:

```sh
kubectl -n zillsh delete pvc data-zillsh-postgres-0 data-zillsh-redis-0
kubectl -n zillsh delete secret zillsh
```

## What differs from the other installs

- **The API is one pod,** never more: on startup it fails every run it finds unfinished, so a second one would fail the first one's. If its node dies, Kubernetes starts it on another. The chart's Postgres and Redis move with their volumes, which depends on the storage: Kubernetes waits until the dead node is removed or [marked out of service](https://kubernetes.io/docs/concepts/cluster-administration/node-shutdown/#non-graceful-node-shutdown), and a volume on a node's own disk can't move. For a database that survives a node, use your own.
- **"This server" isn't offered:** a pod has no machine to manage. A database moved here from a Docker or native install keeps the server that was added as "This server" in its list, but a pod can't reach it at that address, and only its name can be changed. Its instances can't be managed from here.
- **Updates are `helm upgrade`,** never the dashboard.

## When something is wrong

`kubectl -n zillsh get pods`, then `kubectl -n zillsh describe pod <pod>` and `kubectl -n zillsh logs deployment/zillsh-api`.

| | |
|---|---|
| `secret "zillsh" not found`, `couldn't find key …` | The Secret isn't in the release's namespace, or lacks a key |
| `ZILL_SECRET_KEY must be 32 bytes, base64-encoded` | Make it with `openssl rand -base64 32` |
| `password authentication failed for user "zill"` | The password changed after the first install: see above |
| A pod stays `Pending` | No default storage class, or not enough memory for the requests |
