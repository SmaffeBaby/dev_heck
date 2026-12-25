FROM rust:bookworm AS rust-source
WORKDIR /build/backend
COPY backend/Cargo.toml backend/Cargo.lock backend/magnat-ca.crt ./
COPY backend/src ./src

FROM rust-source AS rust-build
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/build/backend/target,sharing=locked \
    cargo build --locked --release --bin dev-check-backend && cp target/release/dev-check-backend /usr/local/bin/dev-check-backend

FROM rust-source AS metrics-agent-build
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/build/backend/target,sharing=locked \
    cargo build --locked --release --features metrics-agent --bin dev-check-metrics-agent \
    && cp target/release/dev-check-metrics-agent /usr/local/bin/dev-check-metrics-agent

FROM scratch AS metrics-agent-binary
COPY --from=metrics-agent-build /usr/local/bin/dev-check-metrics-agent /dev-check-metrics-agent

FROM debian:bookworm-slim AS metrics-agent
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=metrics-agent-build /usr/local/bin/dev-check-metrics-agent /usr/local/bin/
EXPOSE 3012
ENTRYPOINT ["/usr/local/bin/dev-check-metrics-agent"]

FROM node:24-bookworm-slim AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM rust:bookworm AS development
WORKDIR /app
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=dependencies /app/node_modules ./node_modules
COPY backend/Cargo.toml backend/Cargo.lock ./backend/
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    mkdir backend/src && touch backend/src/main.rs \
    && cargo fetch --locked --manifest-path backend/Cargo.toml --target "$(rustc -vV | sed -n 's/^host: //p')" \
    && cp -a /usr/local/cargo/registry /opt/registry
ENV CARGO_HOME=/opt CARGO_TARGET_DIR=/app/target CARGO_PROFILE_DEV_DEBUG=0
CMD ["node", "scripts/dev.mjs"]

FROM dependencies AS build
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build

FROM node:24-bookworm-slim AS backend
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
    MACHINE_HISTORY_FILE=/app/data/machine-history.json GITHUB_APP_STORE=/app/data/github \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
COPY --from=rust-build /usr/local/bin/dev-check-backend /usr/local/bin/
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=metrics-agent-build /usr/local/bin/dev-check-metrics-agent /usr/local/bin/
COPY --from=build --chown=node:node /app/scripts/with-backend.mjs ./scripts/
COPY --from=build --chown=node:node /app/scripts/*.py ./scripts/
RUN mkdir /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", "scripts/with-backend.mjs", "node", ".output/server/index.mjs"]

FROM nginx:alpine AS frontend
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/.output/public/ /usr/share/nginx/html/

FROM node:24-bookworm-slim AS website-browser
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation libnss3-tools \
    && rm -rf /var/lib/apt/lists/*
COPY --from=dependencies /app/node_modules/playwright-core ./node_modules/playwright-core
COPY scripts/website-browser.mjs scripts/website-browser-proxy.mjs ./scripts/
COPY backend/magnat-ca.crt /usr/local/share/ca-certificates/dev-check-magnat.crt
ENV WEBSITE_BROWSER_EXECUTABLE=/usr/bin/chromium HOME=/tmp
USER node
EXPOSE 3011
ENTRYPOINT ["sh", "-ec", "mkdir -p $HOME/.pki/nssdb; certutil -N --empty-password -d sql:$HOME/.pki/nssdb; certutil -A -d sql:$HOME/.pki/nssdb -n dev-check-magnat -t C,, -i /usr/local/share/ca-certificates/dev-check-magnat.crt; exec \"$@\"", "--"]
CMD ["node", "scripts/website-browser.mjs"]
