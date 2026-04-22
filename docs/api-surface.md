# API Surface

Stage 03 расширяет поверхность API до auth/RBAC/setup-контура, сохраняя OpenAPI skeleton как runtime reference.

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
| Catalog | `GET/POST /api/skus`, `POST /api/skus/import`, `GET /api/skus/lookup/{barcodeOrCode}` | Номенклатура и справочник поиска |
| Locations | `GET/POST /api/locations` | Ячейки и зоны склада |
| Users | `GET/POST /api/users` | Команда склада и role-aware управление доступом |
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
