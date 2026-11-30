# PorTCAS Studio. The React bundle is built by server.ts at startup, so the image only needs
# production dependencies. Without hosted settings (STUDIO_MODE=hosted, API_BASE_URL, ...),
# NODE_ENV=production makes the server refuse to start.
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json app.ts server.ts index.html studio.css ./
COPY studio.jsx components.jsx run-detail.jsx workspace.js insight.js progress.js ./
COPY shared ./shared
USER bun
CMD ["bun", "server.ts"]
