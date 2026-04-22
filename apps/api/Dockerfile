FROM node:22-alpine AS base
WORKDIR /app

COPY apps/api/package.json ./
RUN npm install

COPY apps/api ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app

COPY --from=base /app/node_modules /app/node_modules
COPY --from=base /app/dist ./dist
COPY --from=base /app/package.json ./package.json
COPY --from=base /app/sql ./sql

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "node dist/seed.js migrate && node dist/seed.js seed && node dist/index.js"]
