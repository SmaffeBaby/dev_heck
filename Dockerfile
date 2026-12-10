FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM dependencies AS development
COPY vite.config.ts tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]

FROM dependencies AS build
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build

FROM node:24-alpine AS backend
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/scripts/server-inventory.py /app/scripts/storage-inventory.py /app/scripts/dev-projects.py /app/scripts/project-containers.py /app/scripts/dev-trash.py /app/scripts/publish-project.py /app/scripts/container-actions.py ./scripts/
COPY --from=build --chown=node:node /app/scripts/project-files.py /app/scripts/project-architecture.py /app/scripts/project-dom.py /app/scripts/machine-metrics.py /app/scripts/project-git.py /app/scripts/publish-public-project.py /app/scripts/project-scaffold.py /app/scripts/public-site-container.py ./scripts/
RUN mkdir /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]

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
COPY src/services/inventory/magnatCa.server.ts /tmp/magnat-ca.ts
RUN sed -n '/^-----BEGIN CERTIFICATE-----$/,/^-----END CERTIFICATE-----$/p' /tmp/magnat-ca.ts \
        > /usr/local/share/ca-certificates/dev-check-magnat.crt \
    && rm /tmp/magnat-ca.ts
ENV WEBSITE_BROWSER_EXECUTABLE=/usr/bin/chromium HOME=/tmp
USER node
EXPOSE 3011
CMD ["sh", "-ec", "mkdir -p $HOME/.pki/nssdb; certutil -N --empty-password -d sql:$HOME/.pki/nssdb; certutil -A -d sql:$HOME/.pki/nssdb -n dev-check-magnat -t C,, -i /usr/local/share/ca-certificates/dev-check-magnat.crt; exec node scripts/website-browser.mjs"]
