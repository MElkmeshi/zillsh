# Development only (T-095): caches what a fresh test server downloads, in a host folder
# every checkout shares (/cache, see the mirror service in compose.dev.yml). Never in
# production. nginx keeps Ubuntu's packages, PyPI's and GitHub's release files; git
# daemon serves a copy of Odoo's code, refreshed from GitHub once a day.
FROM nginx:1.30.9-alpine3.24

ARG GIT_VERSION=2.54.1-r0

# The cache is a host folder, owned by whoever made it: let git serve it anyway.
RUN apk add --no-cache "git=${GIT_VERSION}" "git-daemon=${GIT_VERSION}" \
 && git config --system safe.directory '*'

COPY mirror/nginx.conf /etc/nginx/nginx.conf
COPY --chmod=0755 mirror/start.sh /usr/local/bin/zillsh-mirror
COPY --chmod=0755 mirror/odoo-refresh.sh /usr/local/bin/zillsh-odoo-refresh

EXPOSE 80 3142 9418
ENTRYPOINT ["/usr/local/bin/zillsh-mirror"]
