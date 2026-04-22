# Склад Старт MVP

Автономный продуктовый каталог для MVP простого склада. Дальнейшую разработку, UX-итерации и инфраструктурные
изменения теперь стоит вести именно из этой папки, не смешивая их с другими складскими продуктами.

Что уже входит в продукт:

- web-кабинет владельца и администратора склада;
- операционный кабинет администратора;
- mobile-first рабочий режим для кладовщика;
- PostgreSQL + Express API + React/Vite UI;
- CSV/XLSX-импорт с preview, partial success и reject-отчетом, экспорт остатков, задания, движения, аудит;
- оффлайн-очередь для рабочих операций в браузере;
- приемка по документу и без документа, адресное размещение и идемпотентные перемещения;
- mobile-first контур кладовщика с `Моя смена`, `Мои задания` и быстрым подтверждением товара;
- единая дизайн-система и product-copy внутри `apps/web`.

## Что уже есть

- приемка;
- приемка по документу и без документа;
- размещение;
- сборка;
- инвентаризация;
- перемещение с защитой от двойного применения;
- товары, штрихкоды, адреса, пользователи и параметры склада;
- пакетная генерация адресной сетки;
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
- Администратор: `lead@sklad.local` / `demo1234`
- Кладовщик: `worker@sklad.local` / `demo1234`

## Первый запуск и роли

- `Владелец` проходит owner-only wizard первого запуска, завершает базовую конфигурацию и видит полный контур продукта.
- `Администратор` работает с каталогом, адресами, задачами, импортом и дашбордом, но не получает owner-only доступ к аудиту и setup.
- `Кладовщик` видит только сменный и исполнительский контур.

Пока первый запуск не завершен, система не пустит администратора и кладовщика внутрь. После логина владелец
автоматически перенаправляется в `/setup`, где задает:

- название склада;
- базовые ячейки;
- первого пользователя;
- первую SKU.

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
Начиная со stage 03 в `verify` также входят auth/RBAC integration tests, smoke логин владельца и кладовщика,
refresh/logout-проверка и owner setup wizard flow. Начиная со stage 05 туда входят preview/import integration tests
для master data и smoke-проверка пакетного создания адресов. Начиная со stage 06 в `verify` также входят
integration tests на `receipt -> putaway -> move`, запрет отрицательных остатков и smoke-сценарий inbound-потока.
Начиная со stage 07 туда также входят worker integration tests на start/confirm/complete flow и smoke-сценарий
`worker login -> start task -> confirm item -> complete task`.

## Продуктовые документы

- [docs/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/README.md>) — индекс документации
- [docs/product-context.md](</O:/Dev/sklad-start/products/sklad-start/docs/product-context.md>) — рамка продукта, роли, сценарии и roadmap
- [docs/design-system.md](</O:/Dev/sklad-start/products/sklad-start/docs/design-system.md>) — единая дизайн-система, tone of voice и mobile UX-правила
- [docs/user-guide.md](</O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md>) — инструкция по использованию продукта
- [docs/domain-data-model.md](</O:/Dev/sklad-start/products/sklad-start/docs/domain-data-model.md>) — текущая доменная модель, инварианты и карта соответствия ТЗ
- [docs/api-surface.md](</O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md>) — текущий API surface и ссылка на OpenAPI skeleton
- [docs/stock-business-rules.md](</O:/Dev/sklad-start/products/sklad-start/docs/stock-business-rules.md>) — правила по остаткам, конфликтам статусов и идемпотентности операций
- [docs/e2e-verification-2026-04-21.md](</O:/Dev/sklad-start/products/sklad-start/docs/e2e-verification-2026-04-21.md>) — отчет по сквозной пользовательской проверке
- [docs/build-prompts/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/README.md>) — последовательность атомарных промптов для поэтапной сборки и развития продукта
- [docs/import-templates/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/import-templates/README.md>) — формат файлов импорта и примерные CSV/XLSX-шаблоны
- [docs/stage-03-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/stage-03-report.md>) — итог stage 03 по auth, RBAC и setup wizard
- [docs/stage-04-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/stage-04-report.md>) — итог stage 04 по owner-shell и dashboard
- [docs/stage-05-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/stage-05-report.md>) — итог stage 05 по master data и imports
- [docs/stage-06-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/stage-06-report.md>) — итог stage 06 по inbound-контуру, размещению и перемещениям
- [docs/stage-07-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/stage-07-report.md>) — итог stage 07 по worker-flow, сборке и жизненному циклу задач

## Основные директории

- `apps/api` — backend API, миграции, seed-данные
- `apps/web` — web/PWA интерфейс
- `docs` — продуктовые документы для автономной работы над `Склад Старт`
- `scripts` — автоматическая smoke-верификация и вспомогательные сценарии
