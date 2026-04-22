FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci --workspace sklad-start-api --include-workspace-root=false --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY apps/api ./apps/api
WORKDIR /app/apps/api
RUN npm run build

FROM node:22-alpine
WORKDIR /app

COPY --from=base /app/node_modules /app/node_modules
COPY --from=base /app/apps/api/dist ./dist
COPY --from=base /app/apps/api/package.json ./package.json
COPY --from=base /app/apps/api/sql ./sql

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "node dist/seed.js migrate && node dist/seed.js seed && node dist/index.js"]
