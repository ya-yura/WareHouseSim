# Склад Старт MVP

Автономный продуктовый каталог для MVP простого склада. Дальнейшую разработку, UX-итерации и инфраструктурные
изменения теперь стоит вести именно из этой папки, не смешивая их с другими складскими продуктами.

Что уже входит в продукт:

- web-кабинет владельца склада;
- mobile-first рабочий режим для кладовщика;
- PostgreSQL + Express API + React/Vite UI;
- CSV-импорт, экспорт остатков, задания, движения, аудит;
- оффлайн-очередь для рабочих операций в браузере;
- единая дизайн-система и product-copy внутри `apps/web`.

## Что уже есть

- приемка;
- размещение;
- сборка;
- инвентаризация;
- перемещение;
- товары, адреса, пользователи;
- остатки по ячейкам;
- журнал аудита;
- seed-данные для демо-запуска.

## Быстрый старт

```bash
docker compose up --build -d
```

После запуска:

- web: [http://localhost:5173](http://localhost:5173)
- api: [http://localhost:4000/api/health](http://localhost:4000/api/health)

## Изолированный workspace-контур

Для автономной работы над этим продуктом теперь можно поднимать отдельный контейнер workspace:

```bash
npm run workspace:up
```

Это запускает сервис `workspace` из [docker-compose.yml](/O:/Dev/sklad-start/products/sklad-start/docker-compose.yml), не смешивая
рабочее окружение `Склад Старт` с соседними продуктами.

## Демо-доступы

- Владелец: `admin@sklad.local` / `demo1234`
- Кладовщик: `worker@sklad.local` / `demo1234`

## Локальная разработка без Docker

1. Создайте PostgreSQL базу `sklad_start`.
2. Скопируйте `apps/api/.env.example` в `apps/api/.env`.
3. Скопируйте `apps/web/.env.example` в `apps/web/.env`.
4. Выполните:

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

## Проверка работоспособности

Базовая автоматическая проверка теперь формализована:

```bash
npm install
npm run verify
```

Команда соберет оба приложения, поднимет контейнеры и выполнит smoke-проверку `health`, web-root, логина и dashboard.
Начиная со stage 02 в `verify` также входит автоматический integration test по миграциям и доменным инвариантам БД.

## Продуктовые документы

- [docs/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/README.md>) — индекс документации
- [docs/product-context.md](</O:/Dev/sklad-start/products/sklad-start/docs/product-context.md>) — рамка продукта, роли, сценарии и roadmap
- [docs/design-system.md](</O:/Dev/sklad-start/products/sklad-start/docs/design-system.md>) — единая дизайн-система, tone of voice и mobile UX-правила
- [docs/user-guide.md](</O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md>) — инструкция по использованию продукта
- [docs/domain-data-model.md](</O:/Dev/sklad-start/products/sklad-start/docs/domain-data-model.md>) — текущая доменная модель, инварианты и карта соответствия ТЗ
- [docs/api-surface.md](</O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md>) — текущий API surface и ссылка на OpenAPI skeleton
- [docs/e2e-verification-2026-04-21.md](</O:/Dev/sklad-start/products/sklad-start/docs/e2e-verification-2026-04-21.md>) — отчет по сквозной пользовательской проверке
- [docs/build-prompts/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/README.md>) — последовательность атомарных промптов для поэтапной сборки и развития продукта

## Основные директории

- `apps/api` — backend API, миграции, seed-данные
- `apps/web` — web/PWA интерфейс
- `docs` — продуктовые документы для автономной работы над `Склад Старт`
- `scripts` — автоматическая smoke-верификация и вспомогательные сценарии
