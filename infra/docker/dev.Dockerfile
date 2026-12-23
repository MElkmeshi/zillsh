# Development tool image: Node, pnpm, Ansible, ansible-lint, shellcheck, rclone and an
# SSH client. Used by the dev, api, web and keys services in compose.dev.yml.

# rclone, as in the API's image, for its backups over SFTP (decision 0011): the .deb
# of its GitHub release for the machine built for, which Docker checks against its
# SHA-256. The servers' version. It is pinned in five places, changed together in
# one task: here, infra/docker/api.Dockerfile, infra/docker/odoo.Dockerfile,
# install.sh (native mode) and infra/ansible/roles/backup/defaults/main.yml (the servers).
FROM scratch AS rclone-amd64
ADD --checksum=sha256:9db7ee9b725bce7cdd195b9183449a4c6fb93cad3e6578e70b87c0bc7f6062e9 \
    https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-linux-amd64.deb /rclone.deb
FROM scratch AS rclone-arm64
ADD --checksum=sha256:c486d404ecbc4bb3d54052a0efaf9e652cf0d2c645e4523f7a2aefa112fe029c \
    https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-linux-arm64.deb /rclone.deb
FROM rclone-${TARGETARCH} AS rclone

FROM node:26.14.0-trixie-slim

ARG ANSIBLE_CORE_VERSION=2.22.1
ARG ANSIBLE_LINT_VERSION=26.11.1
ARG SHELLCHECK_VERSION=0.10.0-1

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client python3-venv \
      "shellcheck=${SHELLCHECK_VERSION}" \
 && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/ansible \
 && /opt/ansible/bin/pip install --no-cache-dir \
      "ansible-core==${ANSIBLE_CORE_VERSION}" "ansible-lint==${ANSIBLE_LINT_VERSION}"
ENV PATH=/opt/ansible/bin:$PATH

# pnpm at exactly the version in package.json's packageManager field.
COPY package.json /tmp/package.json
RUN npm install -g "$(node -p "require('/tmp/package.json').packageManager")" \
 && rm /tmp/package.json

RUN --mount=type=bind,from=rclone,source=/rclone.deb,target=/tmp/rclone.deb dpkg -i /tmp/rclone.deb

USER node
WORKDIR /workspace
