# Production image of the dashboard: the Next.js build and its production
# dependencies, served by `next start`. Built by compose.prod.yml.
#
# The builder's own processor does all the work, for any image: a release builds
# arm64 on amd64, and under QEMU `next build` crashed (SIGILL, v0.16.0). The pages
# are the same for every processor; pnpm fetches the native packages of the image's.
FROM --platform=$BUILDPLATFORM node:26.14.0-trixie-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY apps/web/package.json apps/web/
# The image's processor, as Node names it. The build needs the builder's packages too.
ARG TARGETARCH
RUN case "$TARGETARCH" in amd64) echo x64 ;; *) echo "$TARGETARCH" ;; esac >/cpu
RUN --mount=type=cache,id=pnpm-store,target=/src/.pnpm-store \
    pnpm install --frozen-lockfile --filter @zill/web... --cpu=current --cpu="$(cat /cpu)"
COPY apps/web apps/web
RUN --mount=type=cache,id=pnpm-store,target=/src/.pnpm-store \
    pnpm --filter @zill/web build \
 && pnpm --filter @zill/web deploy --prod --cpu="$(cat /cpu)" /out \
 && cp -r apps/web/.next /out/.next \
 && rm -rf /out/.next/cache
# Zillsh's version, the commit (install.sh passes it), the build date, its license
# and the packages' licenses, for the About page. Last, so a new commit rebuilds
# nothing else.
COPY LICENSE ./
COPY scripts/build-info.mjs scripts/
ARG ZILL_COMMIT=
RUN --mount=type=cache,id=pnpm-store,target=/src/.pnpm-store \
    node scripts/build-info.mjs apps/web /out/build-info.json

FROM node:26.14.0-trixie-slim
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=build /out /app
WORKDIR /app
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
