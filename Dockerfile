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
