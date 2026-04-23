# API Surface

После stage 12 поверхность API получила дополнительный встроенный analytics layer: raw event ingestion, owner/admin dashboard со срезами и CSV-экспорт событий, сохраняя OpenAPI skeleton как runtime reference.

## OpenAPI skeleton

- runtime endpoint: [http://localhost:4000/api/openapi.json](http://localhost:4000/api/openapi.json)
- source: [apps/api/src/openapi.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/openapi.ts)

## Текущие группы endpoint'ов

| Группа | Основные endpoint'ы | Назначение |
|---|---|---|
| Health | `GET /api/health`, `GET /api/readiness`, `GET /api/metrics` | Проверка живости, готовности и service/business telemetry |
| Contract | `GET /api/openapi.json` | OpenAPI skeleton для текущего MVP |
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/refresh`, `POST /api/auth/logout` | Вход, профиль, refresh и завершение сессии |
| Setup | `GET /api/setup/state`, `POST /api/setup/complete` | Tenant state и owner-only wizard первого запуска |
| Dashboard | `GET /api/dashboard` | Aggregates для владельца и администратора |
| Analytics | `GET /api/analytics`, `GET /api/analytics/export`, `POST /api/analytics/events` | Raw analytics, фильтруемый dashboard, UX/system event ingestion и CSV-экспорт |
| Warehouse | `GET/PATCH /api/warehouse` | Настройки текущего склада |
| Catalog | `GET/POST /api/skus`, `PATCH /api/skus/{id}`, `POST /api/skus/import/preview`, `POST /api/skus/import`, `GET /api/skus/lookup/{barcodeOrCode}` | Номенклатура, штрихкоды и импорт с validation report |
| Locations | `GET/POST /api/locations`, `PATCH /api/locations/{id}`, `POST /api/locations/bulk-generate` | Ячейки, зоны склада и массовая генерация сетки |
| Users | `GET/POST /api/users`, `PATCH /api/users/{id}` | Команда склада и role-aware управление доступом |
| Tasks | `GET/POST /api/tasks`, `PATCH /api/tasks/{id}/status` | Постановка и состояние заданий |
| Stock | `GET /api/stock`, `GET /api/stock/export` | Остатки и CSV-экспорт |
| Inventory | `GET /api/inventory/sessions`, `GET /api/inventory/sessions/{id}`, `POST /api/inventory/sessions`, `POST /api/inventory/sessions/{id}/start`, `POST /api/inventory/sessions/{id}/pause`, `POST /api/inventory/sessions/{id}/resume`, `POST /api/inventory/sessions/{id}/close`, `POST /api/inventory/sessions/{id}/lines/{lineId}/count`, `GET /api/inventory/discrepancies` | Полные и циклические сессии инвентаризации, пересчет и сверка расхождений |
| Labels | `POST /api/labels` | Генерация PDF-этикеток `A4/A6` и сохранение артефакта |
| Artifacts | `GET /api/artifacts`, `GET /api/artifacts/{id}/download` | Список готовых артефактов и повторное скачивание |
| Worker | `GET /api/worker/bootstrap` | Bootstrap mobile/PWA-режима кладовщика |
| Operations | `POST /api/operations` | Исполнение приемки, размещения, сборки, пересчета, перемещения |
| Sync | `POST /api/sync/batches`, `GET /api/sync/batches` | Offline-first очередь worker-событий, ack/checkpoint, replay, retry и owner/admin история batch-отправок |
| Audit | `GET /api/audit`, `GET /api/audit/export` | История действий с фильтрами и CSV-экспортом |
| Reports | `GET /api/reports/overview`, `GET /api/reports/discrepancies/export`, `GET /api/reports/pending_tasks/export`, `GET /api/reports/negative_balances/export` | Owner-only сводка и выгрузка проблемных отчетов |
| Integrations | `GET/PATCH /api/integrations/onec/endpoint`, `POST /api/integrations/onec/catalog`, `POST /api/integrations/onec/documents`, `POST /api/integrations/onec/facts/export`, `GET /api/integrations/onec/stock`, `GET /api/integrations/onec/movements`, `GET /api/integrations/jobs`, `POST /api/integrations/jobs/{id}/retry` | 1С connector, импорт каталога и документов, экспорт фактов и журнал integration jobs |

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

## Изменения stage 12

- добавлены operational endpoints:
  - `GET /api/readiness`;
  - `GET /api/metrics`;
- runtime теперь возвращает trace-friendly headers `X-Request-Id`, `X-Trace-Id` и `traceparent`;
- auth получил реальную refresh rotation:
  - старый refresh token становится недействительным сразу после ротации;
  - повторное использование старого refresh token отзывает активные refresh sessions пользователя;
- password policy унифицирована для setup и user-management:
  - минимум 8 символов;
  - минимум одна латинская буква;
  - минимум одна цифра;
  - без пробелов;
- write endpoints защищены burst-limit middleware;
- validation errors теперь стабильно возвращаются как `400`, а не как internal server error.
- API возвращает понятные ошибки для бизнес-конфликтов:
  - неизвестный SKU;
  - недостаточный остаток;
  - неактивная ячейка;
  - конфликт статуса задания;
  - превышение оставшегося объема задания.

## Дополнительный analytics module

- добавлена группа `Analytics`:
  - `GET /api/analytics`;
  - `GET /api/analytics/export`;
  - `POST /api/analytics/events`;
- backend собирает raw telemetry в `analytics_events`:
  - request-level API performance;
  - UX page views;
  - task, operation, inventory, sync, report и integration events;
- `GET /api/analytics` возвращает:
  - summary KPI;
  - live operational snapshot;
  - alerts;
  - timeline;
  - route performance;
  - page usage;
  - team activity;
  - category breakdown;
  - heatmap;
- `POST /api/analytics/events` принимает web-side UX/custom события и связывает их с текущим authenticated user;
- owner/admin web-shell получил отдельный экран `/analytics` с фильтрами и экспортом raw events.

## Изменения stage 07

- `PATCH /api/tasks/{id}/status` теперь поддерживает lifecycle `open -> in_progress -> completed/cancelled` с role-aware guardrails;
- worker может явно взять задачу в работу, но не может отменять ее;
- `GET /api/tasks` и `GET /api/worker/bootstrap` возвращают `remainingQuantity`, чтобы UI мог показывать реальный остаток по задаче;
- worker flow теперь строится на связке:
  - `GET /api/worker/bootstrap`;
  - `PATCH /api/tasks/{id}/status`;
  - `POST /api/operations`;
- smoke и integration tests покрывают сценарий `worker login -> start task -> confirm item -> complete task`.

## Изменения stage 08

- добавлена новая группа `Inventory` для lifecycle инвентаризационных сессий и feed расхождений;
- `POST /api/inventory/sessions` умеет создавать `full` и `cycle` сессии со scope:
  - весь склад;
  - выбранные адреса;
  - выбранные SKU;
  - список count-задач;
- `POST /api/inventory/sessions/{id}/start|pause|resume|close` управляет статусом сессии без двойного закрытия;
- `POST /api/inventory/sessions/{id}/lines/{lineId}/count` фиксирует фактическое количество, автора и дельту;
- `GET /api/inventory/discrepancies` возвращает только закрытые расхождения, требующие owner-внимания;
- при `close` корректировки по строкам записываются как `movement` типа `count` в той же транзакции, что и завершение сессии;
- `verify` теперь покрывает:
  - integration tests на lifecycle session;
  - task-based discrepancy flow;
  - smoke `create session -> count -> close -> view discrepancy`.

## Изменения stage 09

- `POST /api/labels` генерирует PDF-этикетки форматов `A4` и `A6`, запрещает пустые выборки и возвращает метаданные готового артефакта;
- `GET /api/artifacts` и `GET /api/artifacts/{id}/download` дают список сохраненных PDF и повторное скачивание без битых ссылок;
- `GET /api/audit` теперь поддерживает фильтры:
  - `dateFrom`;
  - `dateTo`;
  - `actorUserId`;
  - `action`;
  - `skuQuery`;
  - `documentNumber`;
- `GET /api/audit/export` выгружает ту же выборку журнала в `CSV`;
- `GET /api/reports/overview` возвращает owner-сводку по расхождениям, незавершенным заданиям и отрицательным остаткам;
- `GET /api/reports/*/export` отдают `CSV`-версии проблемных отчетов;
- аудит теперь фиксирует:
  - генерацию label-артефактов;
  - скачивание артефактов;
  - экспорт отчетов.

## Изменения stage 10

- добавлена группа `Sync`:
  - `POST /api/sync/batches`;
  - `GET /api/sync/batches`;
- `POST /api/sync/batches` принимает:
  - `batchId`;
  - `checkpoint`;
  - `device`;
  - массив событий `operation.execute` и `task.status.update`;
- ответ sync batch возвращает:
  - подтвержденный `checkpoint`;
  - summary с `acked`, `replayed`, `conflicts`, `retryable`;
  - статус каждого события;
- повторная доставка одного и того же worker-действия не создает второе движение:
  - операции дедуплицируются по `clientOperationId`;
  - статусные события дедуплицируются по `clientEventId` внутри устройства;
- `GET /api/sync/batches` дает owner/admin последние batch-отправки с устройством, версией приложения и последней проблемой;
- runtime endpoint теперь отражает и stage 09, и stage 10 surface, включая labels, artifacts, reports, audit export и sync.

## Изменения stage 11

- `GET/PATCH /api/integrations/onec/endpoint` дают owner/admin управляемый connector layer:
  - transport `mock` / `http_service` / `odata`;
  - `baseUrl`;
  - `autoRetryLimit`;
  - path для экспорта фактов;
- `POST /api/integrations/onec/catalog` импортирует catalog payload через integration job и alias-based field mapping;
- `POST /api/integrations/onec/documents` превращает `receipt` и `transfer` документы 1С в warehouse tasks;
- `POST /api/integrations/onec/facts/export` формирует факты исполнения по receipt, transfer и inventory adjustment, а затем:
  - либо завершает job локально в `mock`;
  - либо отправляет payload на внешний endpoint через `http_service`/`odata`;
- `GET /api/integrations/jobs` показывает журнал обмена со статусами:
  - `completed`;
  - `manual_retry`;
  - `failed` с dead-letter;
- `POST /api/integrations/jobs/{id}/retry` перезапускает failed/manual_retry job без создания нового business-flow вручную;
- mapping contract покрыт отдельными contract tests, а retry/manual resend подтверждены integration test и smoke.
