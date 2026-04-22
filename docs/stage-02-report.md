# Stage 02 Report

Этап `02-domain-and-data-foundation` выполнен в каталоге `products/sklad-start`.

## Что сделано

- добавлен полноценный migration runner с таблицей `schema_migrations`;
- добавлена миграция [apps/api/sql/002_domain_foundation.sql](/O:/Dev/sklad-start/products/sklad-start/apps/api/sql/002_domain_foundation.sql);
- модель данных расширена до tenant-aware foundation без поломки текущего UI;
- вынесены отдельные service-layer модули для каталога и задач:
  [apps/api/src/services/catalog.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/services/catalog.ts) и
  [apps/api/src/services/tasks.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/services/tasks.ts);
- вынесен OpenAPI skeleton и опубликован через `GET /api/openapi.json`;
- в `movements` добавлен DB-level foundation для `idempotency_key`;
- seed стал воспроизводимо поднимать demo-tenant, barcode foundation, inventory/sync/integration foundation;
- `verify` усилен integration test-слоем по миграциям и инвариантам БД;
- обновлена документация по модели данных и API surface.

## Проверки

Успешно пройдены:

- `npm run build`
- чистый прогон после `docker compose down -v`
- `npm run verify`
- `GET /api/openapi.json` со статусом `200`

## Что соответствует ТЗ лучше, чем раньше

- tenancy больше не зашита неявно только в `warehouse_id`;
- barcode-модель выделена в отдельную сущность;
- подготовлены таблицы для `inventory session`, `sync batch`, `integration job`, `device`;
- часть доменной логики перенесена из route-слоя в service-layer;
- появился контрактный API skeleton и автоматический DB integration test.

## Что остается на следующие этапы

- user-facing workflow для новых foundation-сущностей;
- более глубокая RBAC/tenant-логика на auth-слое;
- полноценные contract tests по endpoint'ам;
- прикладное использование `integration_jobs` и `sync_batches` в UI и бизнес-процессах.

## Git

- branch: `codex/stage-02-domain-foundation`
- push status: `done`
