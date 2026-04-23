# API Reference

Этот документ дополняет [api-surface.md](/O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md) и [openapi.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/openapi.ts). Здесь собраны практические правила использования API: авторизация, основные payload'ы, фильтры, коды ответов и типовые сценарии.

## База

- Base URL: `http://localhost:4000/api`
- Runtime contract skeleton: [http://localhost:4000/api/openapi.json](http://localhost:4000/api/openapi.json)
- Формат запросов: `application/json`, если не указано иначе
- Аутентификация: `Authorization: Bearer <access-token>`

## Health и эксплуатация

### `GET /api/health`

Назначение:

- быстрая liveness-проверка сервиса

Успешный ответ:

```json
{
  "status": "ok",
  "service": "sklad-start-api",
  "version": "0.12.0",
  "environment": "development",
  "now": "2026-04-24T09:00:00.000Z",
  "uptimeSeconds": 123
}
```

### `GET /api/readiness`

Назначение:

- проверка готовности runtime и базы
- проверка примененных миграций и состояния pool

Успешный ответ:

```json
{
  "status": "ready",
  "checks": {
    "database": "ok",
    "migrationsApplied": 10,
    "dbPool": {
      "total": 10,
      "idle": 10,
      "waiting": 0
    }
  }
}
```

### `GET /api/metrics`

Назначение:

- Prometheus-compatible метрики сервиса и бизнеса

Особенности:

- если задан `METRICS_TOKEN`, нужен `Authorization: Bearer <token>` или `X-Metrics-Token`

## Auth

### `POST /api/auth/login`

Вход:

```json
{
  "email": "admin@sklad.local",
  "password": "demo1234"
}
```

Выход:

```json
{
  "token": "<jwt>",
  "user": {
    "id": "uuid",
    "warehouseId": "uuid",
    "warehouseName": "Склад Старт Demo",
    "fullName": "Алексей Владельцев",
    "email": "admin@sklad.local",
    "role": "owner"
  },
  "setup": {
    "status": "completed",
    "needsSetup": false
  }
}
```

Особенности:

- email обрабатывается case-insensitive
- refresh token живет в `HttpOnly cookie`

### `POST /api/auth/refresh`

Назначение:

- получить новый access token по refresh cookie

Особенности:

- используется rotation
- reuse старого refresh token отзывает активные refresh sessions пользователя

### `POST /api/auth/logout`

Назначение:

- завершить refresh session

### `GET /api/auth/me`

Назначение:

- получить текущего пользователя и setup state

## Setup и warehouse

### `GET /api/setup/state`

Возвращает:

- статус первого запуска
- недостающие сущности
- counts по locations/users/skus

### `POST /api/setup/complete`

Назначение:

- owner-only завершение первого запуска

Создает/обновляет:

- склад
- базовые адреса
- первого администратора или кладовщика
- первую SKU

### `GET /api/warehouse`

Назначение:

- прочитать текущие параметры склада

### `PATCH /api/warehouse`

Поддерживаемые поля:

```json
{
  "name": "Новый склад",
  "code": "MSK-01",
  "timezone": "Europe/Moscow"
}
```

## Dashboard и analytics

### `GET /api/dashboard`

Назначение:

- owner/admin overview по складу

Возвращает:

- `stats`
- `nextActions`
- `problemSkus`
- `discrepancies`
- `pendingOperations`
- `recentMovements`

### `GET /api/analytics`

Назначение:

- owner/admin analytics dashboard с фильтрами и срезами

Фильтры query string:

- `dateFrom`
- `dateTo`
- `actorRole`
- `actorUserId`
- `category`
- `source`
- `taskType`
- `operationType`
- `route`
- `status`

Пример:

```http
GET /api/analytics?dateFrom=2026-04-01T00:00:00.000Z&dateTo=2026-04-30T23:59:59.999Z&actorRole=owner
```

Возвращает:

- `summary`
- `liveSnapshot`
- `alerts`
- `timeline`
- `routePerformance`
- `categoryBreakdown`
- `pageUsage`
- `teamActivity`
- `heatmap`
- `filters.options`

### `GET /api/analytics/export`

Назначение:

- экспорт raw analytics events в CSV

Использует те же фильтры, что и `GET /api/analytics`.

### `POST /api/analytics/events`

Назначение:

- принять UX/custom событие из web-клиента

Пример:

```json
{
  "category": "ux",
  "eventName": "page.view",
  "source": "web",
  "route": "/analytics",
  "pageKey": "Аналитика",
  "metadata": {
    "title": "Аналитика"
  }
}
```

## Catalog, locations и users

### `GET /api/skus`

Параметры:

- `search`

### `POST /api/skus`

Пример:

```json
{
  "skuCode": "BOX-001",
  "barcode": "4607000010011",
  "barcodes": ["BOX-001-A", "BOX-001-B"],
  "name": "Коробка S",
  "unit": "шт",
  "reorderPoint": 15,
  "active": true,
  "markable": false
}
```

### `PATCH /api/skus/{id}`

Назначение:

- обновление карточки SKU, статуса и баркодов

### `POST /api/skus/import/preview`

Назначение:

- validation report без записи в каталог

### `POST /api/skus/import`

Назначение:

- частично успешный импорт каталога

### `GET /api/skus/lookup/{barcodeOrCode}`

Назначение:

- быстрый resolve SKU по коду или баркоду

### `GET /api/locations`

Назначение:

- список адресов текущего склада

### `POST /api/locations`

Поддерживаемые поля:

- `code`
- `name`
- `kind`
- `zone`
- `active`

### `PATCH /api/locations/{id}`

Назначение:

- редактирование адреса и active-флага

### `POST /api/locations/bulk-generate`

Назначение:

- пакетное создание сетки адресов

Пример:

```json
{
  "zone": "A",
  "kind": "storage",
  "rowFrom": 1,
  "rowTo": 2,
  "shelfFrom": 1,
  "shelfTo": 2,
  "binFrom": 1,
  "binTo": 3
}
```

### `GET /api/users`

Назначение:

- список пользователей

### `POST /api/users`

Пример:

```json
{
  "fullName": "Ирина Кладовщик",
  "email": "worker-1@sklad.local",
  "phone": "+79990000000",
  "password": "demo1234",
  "role": "worker"
}
```

### `PATCH /api/users/{id}`

Особенности:

- изменение email/role/status/password отзывает активные refresh sessions пользователя
- пароль проходит password policy

## Tasks и worker flow

### `GET /api/tasks`

Фильтры:

- `status`
- `type`

### `POST /api/tasks`

Пример:

```json
{
  "type": "receive",
  "title": "Принять поставку",
  "note": "Поставщик уже на рампе",
  "priority": "high",
  "skuId": "uuid",
  "targetLocationId": "uuid",
  "plannedQuantity": 12,
  "assignedTo": "uuid",
  "documentNumber": "UPD-12345",
  "documentDate": "2026-04-24",
  "counterparty": "ООО Поставщик",
  "sourceLabel": "Документ 1С"
}
```

### `PATCH /api/tasks/{id}/status`

Пример:

```json
{
  "status": "in_progress"
}
```

Поддерживаемые статусы:

- `open`
- `in_progress`
- `completed`
- `cancelled`

### `GET /api/worker/bootstrap`

Назначение:

- mobile/PWA bootstrap кладовщика

Возвращает:

- активные задачи
- доступные адреса
- список SKU
- последние batch/sync данные

## Operations, stock и inventory

### `POST /api/operations`

Назначение:

- выполнить складскую операцию

Поддерживаемые `type`:

- `receive`
- `putaway`
- `pick`
- `count`
- `transfer`

Пример:

```json
{
  "type": "pick",
  "clientOperationId": "uuid",
  "taskId": "uuid",
  "barcode": "4607000010011",
  "quantity": 2,
  "sourceLocationId": "uuid",
  "targetLocationId": "uuid",
  "note": "Сборка для маркетплейса"
}
```

Особенности:

- идемпотентность по `clientOperationId`
- бизнес-валидация количества, SKU, адресов и статусов задачи

### `GET /api/stock`

Фильтры:

- `search`
- `locationId`

### `GET /api/stock/export`

Назначение:

- CSV-экспорт остатков

### `GET /api/inventory/sessions`

Назначение:

- список инвентаризационных сессий

### `POST /api/inventory/sessions`

Пример:

```json
{
  "title": "Циклический пересчет А-зоны",
  "note": "Проверка перед закупкой",
  "sessionType": "cycle",
  "scopeKind": "locations",
  "locationIds": ["uuid"]
}
```

### `POST /api/inventory/sessions/{id}/start`

Назначение:

- старт сессии

### `POST /api/inventory/sessions/{id}/pause`

Назначение:

- пауза сессии

### `POST /api/inventory/sessions/{id}/resume`

Назначение:

- возобновление сессии

### `POST /api/inventory/sessions/{id}/close`

Назначение:

- закрытие с reconciliation и корректировками

### `POST /api/inventory/sessions/{id}/lines/{lineId}/count`

Пример:

```json
{
  "countedQuantity": 7,
  "note": "Факт по верхней полке"
}
```

### `GET /api/inventory/discrepancies`

Назначение:

- список закрытых расхождений

## Labels, artifacts, audit и reports

### `POST /api/labels`

Пример:

```json
{
  "format": "A4",
  "skuIds": ["uuid", "uuid"],
  "copies": 2,
  "title": "Переэтикетка"
}
```

### `GET /api/artifacts`

Параметры:

- `kind`
- `limit`

### `GET /api/artifacts/{id}/download`

Назначение:

- скачать ранее созданный артефакт

### `GET /api/audit`

Фильтры:

- `limit`
- `dateFrom`
- `dateTo`
- `actorUserId`
- `action`
- `skuQuery`
- `documentNumber`

### `GET /api/audit/export`

Назначение:

- CSV-экспорт аудита с теми же фильтрами

### `GET /api/reports/overview`

Возвращает:

- summary по расхождениям
- pending tasks
- negative balances

### `GET /api/reports/discrepancies/export`
### `GET /api/reports/pending_tasks/export`
### `GET /api/reports/negative_balances/export`

Назначение:

- CSV-экспорт owner-only отчетов

## Sync

### `POST /api/sync/batches`

Назначение:

- отправить offline batch worker-событий

Пример:

```json
{
  "batchId": "uuid",
  "checkpoint": 42,
  "device": {
    "id": "uuid",
    "name": "Pixel 8",
    "platform": "android",
    "appVersion": "0.12.0"
  },
  "events": [
    {
      "clientEventId": "uuid",
      "sequence": 43,
      "kind": "task.status.update",
      "payload": {
        "taskId": "uuid",
        "status": "in_progress"
      }
    }
  ]
}
```

Ответ возвращает:

- `status`
- `checkpoint.acknowledged`
- `summary`
- statuses по каждому событию

### `GET /api/sync/batches`

Фильтры:

- `limit`
- `status`

## Integrations / 1C

### `GET /api/integrations/onec/endpoint`

Назначение:

- текущая конфигурация connector endpoint

### `PATCH /api/integrations/onec/endpoint`

Пример:

```json
{
  "status": "active",
  "baseUrl": "https://1c.example.local",
  "settings": {
    "transport": "mock",
    "autoRetryLimit": 2
  }
}
```

### `POST /api/integrations/onec/catalog`

Назначение:

- импорт каталога через integration job

### `POST /api/integrations/onec/documents`

Назначение:

- импорт receipt/transfer документов в warehouse tasks

### `POST /api/integrations/onec/facts/export`

Назначение:

- экспорт receipt/transfer/inventory adjustment фактов

### `GET /api/integrations/jobs`

Фильтры:

- `limit`
- `status`

### `POST /api/integrations/jobs/{id}/retry`

Назначение:

- manual retry failed/manual_retry jobs

### `GET /api/integrations/onec/stock`
### `GET /api/integrations/onec/movements`

Назначение:

- диагностические view для stock/movement exchange

## Коды ошибок

Типовые коды:

- `400` — validation/business conflict
- `401` — нет access token, истекла сессия или невалиден refresh/metrics token
- `403` — недостаточно прав
- `404` — сущность или отчет не найдены
- `429` — burst/rate limit
- `500` — внутренняя ошибка
- `503` — внешняя интеграция или readiness/database временно недоступны

Стандартный формат ошибки:

```json
{
  "error": "Некорректные входные данные",
  "details": [
    {
      "path": "password",
      "message": "Пароль должен содержать минимум 8 символов"
    }
  ]
}
```
