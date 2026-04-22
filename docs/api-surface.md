# API Surface

Stage 06 расширяет поверхность API до полного inbound-контура с идемпотентными операциями, сохраняя OpenAPI skeleton как runtime reference.

## OpenAPI skeleton

- runtime endpoint: [http://localhost:4000/api/openapi.json](http://localhost:4000/api/openapi.json)
- source: [apps/api/src/openapi.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/openapi.ts)

## Текущие группы endpoint'ов

| Группа | Основные endpoint'ы | Назначение |
|---|---|---|
| Health | `GET /api/health` | Проверка живости сервиса |
| Contract | `GET /api/openapi.json` | OpenAPI skeleton для текущего MVP |
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/refresh`, `POST /api/auth/logout` | Вход, профиль, refresh и завершение сессии |
| Setup | `GET /api/setup/state`, `POST /api/setup/complete` | Tenant state и owner-only wizard первого запуска |
| Dashboard | `GET /api/dashboard` | Aggregates для владельца и администратора |
| Warehouse | `GET/PATCH /api/warehouse` | Настройки текущего склада |
| Catalog | `GET/POST /api/skus`, `PATCH /api/skus/{id}`, `POST /api/skus/import/preview`, `POST /api/skus/import`, `GET /api/skus/lookup/{barcodeOrCode}` | Номенклатура, штрихкоды и импорт с validation report |
| Locations | `GET/POST /api/locations`, `PATCH /api/locations/{id}`, `POST /api/locations/bulk-generate` | Ячейки, зоны склада и массовая генерация сетки |
| Users | `GET/POST /api/users`, `PATCH /api/users/{id}` | Команда склада и role-aware управление доступом |
| Tasks | `GET/POST /api/tasks`, `PATCH /api/tasks/{id}/status` | Постановка и состояние заданий |
| Stock | `GET /api/stock`, `GET /api/stock/export` | Остатки и CSV-экспорт |
| Worker | `GET /api/worker/bootstrap` | Bootstrap mobile/PWA-режима кладовщика |
| Operations | `POST /api/operations` | Исполнение приемки, размещения, сборки, пересчета, перемещения |
| Audit | `GET /api/audit` | История действий |
| Integrations | `POST /api/integrations/onec/catalog`, `POST /api/integrations/onec/stock`, `GET /api/integrations/onec/stock`, `GET /api/integrations/onec/movements` | Текущий легкий контур 1С-подобного обмена |

## Изменения stage 03

- auth-контур расширен до `login`, `me`, `refresh`, `logout`;
- добавлен `setup state` и owner-only `setup wizard`;
- роли приведены к `owner`, `admin`, `worker`;
- dashboard, catalog, users, stock export и task flows получили явные RBAC-ограничения;
- refresh-сессии вынесены в отдельную таблицу `auth_sessions`;
- worker получил явный запрет на изменение чужих заданий;
- runtime OpenAPI обновлен под новые auth/setup endpoint'ы.

## Изменения stage 04

- `GET /api/dashboard` теперь отдает не только базовые счетчики, но и owner-oriented payload:
  `generatedAt`, action-oriented KPI, `nextActions`, `problemSkus`, `discrepancies`, `pendingOperations`;
- backend dashboard logic вынесена в отдельный service-layer [apps/api/src/services/dashboard.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/services/dashboard.ts);
- smoke-проверка теперь покрывает owner navigation flow по ключевым разделам.

## Изменения stage 05

- добавлен `GET/PATCH /api/warehouse` для owner-managed параметров склада;
- каталог расширен до `PATCH /api/skus/{id}` и multi-barcode карточек;
- импорт теперь состоит из `preview` и `apply`, возвращает validation report, partial success и CSV reject-report;
- адреса поддерживают `PATCH /api/locations/{id}` и `POST /api/locations/bulk-generate`;
- пользователи поддерживают `PATCH /api/users/{id}` с role/status/password update flow;
- integration tests покрывают успешный и ошибочный импорт, а smoke теперь проверяет bulk creation адресов.

## Изменения stage 06

- `POST /api/tasks` теперь принимает receipt metadata для задач приемки:
  - `documentNumber`;
  - `documentDate`;
  - `counterparty`;
  - `sourceLabel`;
- `GET /api/tasks` и `GET /api/worker/bootstrap` возвращают `metadata`, чтобы UI мог достраивать inbound-контекст без дополнительных запросов;
- `POST /api/operations` переведен на единый transaction-safe execution flow:
  - приемка;
  - размещение;
  - перемещение;
  - сборка;
  - пересчет;
- `POST /api/operations` поддерживает `clientOperationId` для идемпотентного повторного запроса;
- операции теперь согласованно обновляют:
  - `stock_balances`;
  - `movements`;
  - `audit_events`;
  - прогресс задания, если операция идет по `taskId`;
- API возвращает понятные ошибки для бизнес-конфликтов:
  - неизвестный SKU;
  - недостаточный остаток;
  - неактивная ячейка;
  - конфликт статуса задания;
  - превышение оставшегося объема задания.

## Изменения stage 07

- `PATCH /api/tasks/{id}/status` теперь поддерживает lifecycle `open -> in_progress -> completed/cancelled` с role-aware guardrails;
- worker может явно взять задачу в работу, но не может отменять ее;
- `GET /api/tasks` и `GET /api/worker/bootstrap` возвращают `remainingQuantity`, чтобы UI мог показывать реальный остаток по задаче;
- worker flow теперь строится на связке:
  - `GET /api/worker/bootstrap`;
  - `PATCH /api/tasks/{id}/status`;
  - `POST /api/operations`;
- smoke и integration tests покрывают сценарий `worker login -> start task -> confirm item -> complete task`.
