# API Surface

Stage 02 фиксирует текущую поверхность API и добавляет базовый контрактный skeleton.

## OpenAPI skeleton

- runtime endpoint: [http://localhost:4000/api/openapi.json](http://localhost:4000/api/openapi.json)
- source: [apps/api/src/openapi.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/openapi.ts)

## Текущие группы endpoint'ов

| Группа | Основные endpoint'ы | Назначение |
|---|---|---|
| Health | `GET /api/health` | Проверка живости сервиса |
| Contract | `GET /api/openapi.json` | OpenAPI skeleton для текущего MVP |
| Auth | `POST /api/auth/login`, `GET /api/auth/me` | Вход и профиль пользователя |
| Dashboard | `GET /api/dashboard` | Owner overview и агрегаты смены |
| Catalog | `GET/POST /api/skus`, `POST /api/skus/import`, `GET /api/skus/lookup/{barcodeOrCode}` | Номенклатура и справочник поиска |
| Locations | `GET/POST /api/locations` | Ячейки и зоны склада |
| Users | `GET/POST /api/users` | Команда склада |
| Tasks | `GET/POST /api/tasks`, `PATCH /api/tasks/{id}/status` | Постановка и состояние заданий |
| Stock | `GET /api/stock`, `GET /api/stock/export` | Остатки и CSV-экспорт |
| Worker | `GET /api/worker/bootstrap` | Bootstrap mobile/PWA-режима кладовщика |
| Operations | `POST /api/operations` | Исполнение приемки, размещения, сборки, пересчета, перемещения |
| Audit | `GET /api/audit` | История действий |
| Integrations | `POST /api/integrations/onec/catalog`, `POST /api/integrations/onec/stock`, `GET /api/integrations/onec/stock`, `GET /api/integrations/onec/movements` | Текущий легкий контур 1С-подобного обмена |

## Изменения stage 02

- contract skeleton вынесен в явный runtime endpoint;
- SKU catalog теперь обслуживается через отдельный service-layer;
- task listing/creation/status transitions обслуживаются через отдельный service-layer;
- операции получили DB-level foundation для идемпотентности через `movements.idempotency_key`.
