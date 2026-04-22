FROM node:22-alpine AS build
WORKDIR /app

ARG VITE_API_URL=http://localhost:4000/api
ENV VITE_API_URL=$VITE_API_URL

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --workspace sklad-start-web --include-workspace-root=false --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY apps/web ./apps/web
WORKDIR /app/apps/web
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY apps/web/static-server.mjs ./static-server.mjs
COPY --from=build /app/apps/web/dist ./dist
EXPOSE 80
CMD ["node", "static-server.mjs"]
