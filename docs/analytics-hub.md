# Analytics Hub

`Analytics Hub` — встроенный в `Склад Старт` отдельный подсистемный контур для сбора, хранения и анализа статистики работы продукта. Он не требует внешнего BI и работает поверх собственного event-layer в PostgreSQL.

## Что собирается

- техническая телеметрия API:
  - маршрут;
  - метод;
  - код ответа;
  - длительность;
  - request/trace identifiers;
- UX-события из web-shell:
  - просмотры страниц;
  - route/page labels;
  - контекст текущего экрана;
- бизнес-события:
  - создание и смена статуса заданий;
  - складские операции;
  - lifecycle инвентаризаций;
  - генерация label-артефактов;
  - offline sync batches;
  - integration jobs и обновления 1С endpoint.

## Где хранится

- raw storage: таблица `analytics_events`;
- migration: [apps/api/sql/010_analytics_hub.sql](/O:/Dev/sklad-start/products/sklad-start/apps/api/sql/010_analytics_hub.sql);
- backend service: [apps/api/src/services/analytics.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/services/analytics.ts).

Таблица хранит как общие поля события, так и измерения для срезов:

- `category`, `event_name`, `source`, `status`;
- `route`, `http_method`, `http_status`, `duration_ms`;
- `page_key`;
- `actor_user_id`, `actor_role`;
- `task_type`, `operation_type`, `sync_status`, `integration_status`;
- `entity_type`, `entity_id`, `sku_id`, `location_id`;
- `metadata`, `occurred_at`.

## Как анализируется

Owner/admin dashboard `/analytics` строится из двух слоев:

- raw event analytics:
  - timeline по дням;
  - route performance;
  - page usage;
  - category breakdown;
  - team activity;
  - heatmap по дням недели и часам;
- live operational snapshot:
  - открытые и активные задания;
  - расхождения;
  - failed sync batches;
  - dead-letter integration jobs;
  - активные устройства;
  - готовые label artifacts.

## API

- `GET /api/analytics` — сводный analytics overview с фильтрами;
- `GET /api/analytics/export` — выгрузка raw events в CSV;
- `POST /api/analytics/events` — client-side UX/custom events из web shell.

## UX-принципы экрана

- сначала сигнал и решение, потом детализация;
- фильтры собраны в один верхний блок;
- отдельные карточки показывают:
  - здоровье API;
  - usage;
  - активность команды;
  - пики нагрузки;
  - проблемные operational zones;
- CSV raw layer доступен прямо из интерфейса, чтобы не приходилось ходить в базу.

## Фактическая проверка

На `2026-04-23` модуль подтвержден реальным прогоном:

- build API + web: `PASS`;
- integration test `analytics-dashboard.integration.test.ts`: `PASS`;
- полный `npm run verify`: `PASS`;
- acceptance journey всего продукта после интеграции analytics: `PASS`.
