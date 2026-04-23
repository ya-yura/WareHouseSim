# Development Guide

Этот документ нужен для дальнейшей разработки `Склад Старт` как отдельного продукта: локальный запуск, структура монорепы, правила внесения изменений, миграции, тестирование и безопасный релиз.

## 1. Картина проекта

Репозиторий продукта находится в:

- [products/sklad-start](/O:/Dev/sklad-start/products/sklad-start)

Основные части:

- [apps/api](/O:/Dev/sklad-start/products/sklad-start/apps/api) — Express API, PostgreSQL access, migrations, seed, integration tests
- [apps/web](/O:/Dev/sklad-start/products/sklad-start/apps/web) — React/Vite frontend
- [scripts](/O:/Dev/sklad-start/products/sklad-start/scripts) — smoke, acceptance, DR rehearsal
- [docs](/O:/Dev/sklad-start/products/sklad-start/docs) — продуктовая, эксплуатационная и техническая документация
- [docker-compose.yml](/O:/Dev/sklad-start/products/sklad-start/docker-compose.yml) — локальный compose-контур

## 2. Быстрый старт разработчика

### Локально через Docker

```bash
docker compose up --build -d
```

Что поднимается:

- `postgres`
- `api`
- `web`

API-контейнер при старте:

1. применяет миграции
2. накатывает seed
3. запускает backend

### Локально без Docker

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Нужна PostgreSQL база `sklad_start`.

## 3. Окружение и конфигурация

Backend env:

- [apps/api/.env.example](/O:/Dev/sklad-start/products/sklad-start/apps/api/.env.example)

Ключевые переменные:

- `DATABASE_URL`
- `JWT_SECRET`
- `APP_ORIGIN`
- `COOKIE_SECURE`
- `BCRYPT_ROUNDS`
- `WRITE_BURST_LIMIT`
- `AUTH_BURST_LIMIT`
- `METRICS_TOKEN`
- `APP_VERSION`
- `LOG_LEVEL`

Рекомендации:

- в production не использовать placeholder `JWT_SECRET`
- для HTTPS-контуров всегда включать `COOKIE_SECURE=true`
- для scrape metrics задавать `METRICS_TOKEN`

## 4. Структура backend

Основной поток backend:

- [src/index.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/index.ts) — сборка Express app, middleware, routes
- [src/auth.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/auth.ts) — JWT auth и role guardrails
- [src/security.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/security.ts) — password policy, auth/write burst limits
- [src/observability.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/observability.ts) — logs, tracing headers, Prometheus metrics
- [src/db.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/db.ts) — pg pool и transaction helper

Правило слоев:

- `routes/*` — только parse/validate/request-response orchestration
- `services/*` — бизнес-логика и работа с БД
- `sql/*` — schema migrations
- `tests/*` — integration/contract coverage

## 5. Структура frontend

Основной поток web:

- [src/main.tsx](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/main.tsx) — bootstrapping
- [src/App.tsx](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/App.tsx) — routes
- [src/components/AppShell.tsx](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/components/AppShell.tsx) — owner/admin shell
- [src/lib/api.ts](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/lib/api.ts) — типизированный API client
- [src/lib/session.tsx](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/lib/session.tsx) — session management
- [src/tokens.css](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/tokens.css) — token layer design system
- [src/styles.css](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/styles.css) — component/pattern styles

Правило UI:

- новые цвета, spacing, radii, shadows и semantic statuses добавлять только в `tokens.css`
- `styles.css` и страницы используют токены, а не raw `rgba/#hex`

## 6. Как добавлять новую backend-фичу

Рекомендуемый порядок:

1. определить domain impact и роль
2. создать migration при необходимости
3. добавить/обновить service
4. подключить route
5. расширить `lib/api.ts` и UI
6. добавить integration test
7. обновить smoke/acceptance, если это пользовательский путь
8. обновить docs

### Миграции

Миграции лежат в:

- [apps/api/sql](/O:/Dev/sklad-start/products/sklad-start/apps/api/sql)

Правила:

- только возрастающая нумерация: `011_*`, `012_*` и далее
- миграция должна быть идемпотентной, если это возможно
- после добавления миграции нужно проверить:
  - `db:migrate`
  - `seed`
  - `readiness`
  - integration tests

### Seed

Seed entrypoint:

- [apps/api/src/seed.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/seed.ts)

Если новая фича требует демо-данных:

- лучше добавлять минимально достаточные данные
- не ломать существующие smoke/acceptance сценарии

## 7. Как добавлять новую frontend-фичу

Рекомендуемый порядок:

1. определить экран и роль доступа
2. добавить типы и методы в `lib/api.ts`
3. встроить route в `App.tsx`
4. при необходимости расширить `AppShell`
5. стили строить через существующие паттерны:
   - `surface-card`
   - `page-hero`
   - `metric-card`
   - `notice`
   - `badge`
   - `form-grid`
6. если паттерн новый и повторно используемый, сначала оформить его через design tokens и общий CSS слой

## 8. Тестовый контур

### Build

```bash
npm run build
```

### Основная локальная проверка

```bash
npm run verify
```

Что включает:

- build API + web
- `docker compose up --build -d`
- integration tests
- smoke
- acceptance journey

### Полный локальный релизный прогон

```bash
npm run ci:local
```

Что включает:

- `npm run verify`
- `npm run dr:rehearsal`

### Где лежат проверки

- integration tests: [apps/api/src/tests](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/tests)
- smoke: [scripts/smoke.mjs](/O:/Dev/sklad-start/products/sklad-start/scripts/smoke.mjs)
- acceptance: [scripts/acceptance.mjs](/O:/Dev/sklad-start/products/sklad-start/scripts/acceptance.mjs)
- DR: [scripts/dr-rehearsal.mjs](/O:/Dev/sklad-start/products/sklad-start/scripts/dr-rehearsal.mjs)

## 9. Контейнерный контур

Основной compose:

- [docker-compose.yml](/O:/Dev/sklad-start/products/sklad-start/docker-compose.yml)

Особенности:

- web собирается как production bundle и отдается статическим сервером
- api собирается в отдельный runtime image
- postgres имеет healthcheck
- `api` стартует только после healthy `postgres`

Если меняется runtime flow контейнера, нужно повторно прогонять:

- `docker compose up --build -d`
- `npm run ci:local`

## 10. Наблюдаемость и analytics

Новые изменения должны учитывать уже существующие слои:

- observability:
  - readiness
  - metrics
  - structured logs
  - trace/request ids
- analytics hub:
  - [docs/analytics-hub.md](/O:/Dev/sklad-start/products/sklad-start/docs/analytics-hub.md)

Если добавляется новый критичный пользовательский поток:

- решить, нужен ли audit trail
- решить, нужен ли analytics event
- решить, нужны ли business metrics в `/api/metrics`

## 11. Документация, которую нужно обновлять при изменениях

Минимум:

- [README.md](/O:/Dev/sklad-start/products/sklad-start/README.md)
- [docs/README.md](/O:/Dev/sklad-start/products/sklad-start/docs/README.md)
- [docs/user-guide.md](/O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md)
- [docs/api-surface.md](/O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md)
- [docs/api-reference.md](/O:/Dev/sklad-start/products/sklad-start/docs/api-reference.md)

По необходимости:

- [docs/domain-data-model.md](/O:/Dev/sklad-start/products/sklad-start/docs/domain-data-model.md)
- [docs/design-system.md](/O:/Dev/sklad-start/products/sklad-start/docs/design-system.md)
- [docs/reporting.md](/O:/Dev/sklad-start/products/sklad-start/docs/reporting.md)
- [docs/1c-integration-boundaries.md](/O:/Dev/sklad-start/products/sklad-start/docs/1c-integration-boundaries.md)
- stage report для соответствующего крупного этапа

## 12. Git-порядок работы

Рекомендуемый порядок:

1. выполнить `git status`
2. убедиться, что понимаете уже существующие изменения в worktree
3. внести свою фичу без отката чужих правок
4. прогнать минимум `npm run verify:build`, а для значимых изменений `npm run ci:local`
5. закоммитить понятным сообщением
6. выполнить push

Нельзя:

- делать destructive reset чужих изменений
- откатывать незнакомые файлы без явной необходимости

## 13. Чеклист перед merge/release

- build зеленый
- `npm run ci:local` зеленый
- compose-контур стартует без ручных подпорок
- docs обновлены
- user path не сломан
- если менялся API:
  - обновлен `openapi.ts`
  - обновлены `api-surface.md` и `api-reference.md`
- если менялся UI:
  - токены и design-system не разъехались

## 14. Куда развивать проект дальше

Ближайшие разумные направления:

- выделение UI primitives в отдельный layer поверх token system
- расширение acceptance сценариев на analytics dashboard
- отдельный staging deploy с автоматическим post-deploy smoke
- усиление API contract docs до полноценной OpenAPI schema coverage
- вынос repeated business SQL в более явные repository/query helpers
