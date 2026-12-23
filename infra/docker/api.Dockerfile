# Production image of the API and engine: the built app, its production
# dependencies, Ansible, an SSH client, rclone and the playbooks. Built by
# compose.prod.yml.

# rclone, for the API to prune, delete and download backups over SFTP (decision
# 0011): the .deb of its GitHub release for the machine built for, which Docker
# checks against its SHA-256. The servers' version. It is pinned in five places,
# changed together in one task: here, infra/docker/dev.Dockerfile,
# infra/docker/odoo.Dockerfile, install.sh (native mode) and
# infra/ansible/roles/backup/defaults/main.yml (the servers).
FROM scratch AS rclone-amd64
ADD --checksum=sha256:9db7ee9b725bce7cdd195b9183449a4c6fb93cad3e6578e70b87c0bc7f6062e9 \
    https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-linux-amd64.deb /rclone.deb
FROM scratch AS rclone-arm64
ADD --checksum=sha256:c486d404ecbc4bb3d54052a0efaf9e652cf0d2c645e4523f7a2aefa112fe029c \
    https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-linux-arm64.deb /rclone.deb
FROM rclone-${TARGETARCH} AS rclone

FROM node:26.14.0-trixie-slim AS build
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm-store,target=/src/.pnpm-store \
    pnpm install --frozen-lockfile --filter @zill/api...
COPY apps/api apps/api
RUN pnpm --filter @zill/api build \
 && pnpm --filter @zill/api deploy --prod /out \
 && cp -r apps/api/dist /out/dist
# Zillsh's version, the commit (install.sh passes it), the build date and the
# packages' licenses, for the About page. Last, so a new commit rebuilds nothing else.
COPY LICENSE ./
COPY scripts/build-info.mjs scripts/
ARG ZILL_COMMIT=
RUN --mount=type=cache,id=pnpm-store,target=/src/.pnpm-store \
    node scripts/build-info.mjs apps/api /out/build-info.json

FROM node:26.14.0-trixie-slim
ARG ANSIBLE_CORE_VERSION=2.22.1
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssh-client python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/ansible \
 && /opt/ansible/bin/pip install --no-cache-dir "ansible-core==${ANSIBLE_CORE_VERSION}"
RUN --mount=type=bind,from=rclone,source=/rclone.deb,target=/tmp/rclone.deb dpkg -i /tmp/rclone.deb
ENV PATH=/app/node_modules/.bin:/opt/ansible/bin:$PATH \
    NODE_ENV=production \
    ZILL_ANSIBLE_DIR=/opt/zill/ansible

COPY infra/ansible /opt/zill/ansible
COPY --from=build /out /app
WORKDIR /app
USER node
EXPOSE 3000
# Apply pending migrations, then hand PID 1 to the app.
CMD ["sh", "-c", "typeorm migration:run -d dist/data-source.js && exec node dist/main.js"]
