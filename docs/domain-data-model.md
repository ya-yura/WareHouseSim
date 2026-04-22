# Domain Data Model

Этот документ фиксирует состояние доменного и data-foundation слоя после stage 02.

## Ключевые сущности

| Сущность | Статус в коде | Комментарий |
|---|---|---|
| `tenant` | Основа готова | Есть таблица `tenants`, tenant-aware связи и backfill существующих данных |
| `warehouse` | Основа готова | Склад теперь принадлежит tenant и имеет operational-поля `active`, `updated_at` |
| `user` | Основа готова | Пользователь tenant-aware, остается текущая роль-модель `owner/worker` |
| `sku` | Основа готова | Основная номенклатура сохранена без поломки UI |
| `sku_barcode` | Основа готова | Вынесена отдельная таблица штрихкодов с primary barcode и уникальностью по складу |
| `location` | Основа готова | Сохранилась совместимость с текущим UI, добавлены `zone`, `active` |
| `stock_balance` | Основа готова | Добавлены tenant-aware связи и проверка на неотрицательный остаток |
| `task` | Основа готова | Добавлены более строгие инварианты количества, distinct locations и idempotency foundation |
| `movement` | Основа готова | Событийный журнал движений стал хранить `idempotency_key` |
| `audit_event` | Основа готова | Аудит tenant-aware без ломки текущего интерфейса |
| `inventory_session` | Каркас готов | Таблицы созданы, полный пользовательский flow будет усилен отдельным этапом |
| `inventory_count_line` | Каркас готов | Хранение строк пересчета уже предусмотрено |
| `device` | Каркас готов | Основа для mobile/offline telemetry и sync |
| `sync_batch` | Каркас готов | Основа для checkpoint/retry слоя следующего этапа |
| `sync_event` | Каркас готов | Хранение событий синхронизации подготовлено |
| `integration_endpoint` | Каркас готов | Подготовлена точка конфигурации внешних коннекторов |
| `integration_job` | Каркас готов | Подготовлен журнал обмена и retries foundation |

## Явные инварианты

- `locations`: уникальность `code` внутри склада сохраняется.
- `stock_balances`: количество не может быть отрицательным.
- `tasks`: `planned_quantity >= 0`, `completed_quantity >= 0`, `completed_quantity <= planned_quantity`.
- `tasks`: `source_location_id` и `target_location_id` не могут совпадать.
- `sku_barcodes`: один и тот же код не может принадлежать двум SKU в пределах склада.
- `movements`: появился отдельный `idempotency_key` для дедупликации клиентских операций.

## Что уже соответствует ТЗ лучше, чем раньше

- tenancy больше не подразумевается неявно через один `warehouse_id`;
- barcode-модель выделена в отдельную сущность, а не “прилипла” только к `skus`;
- подготовлены каркасные сущности для inventory/sync/integration без переписывания текущего UI;
- появился migration runner с таблицей `schema_migrations`;
- seed теперь заполняет не только базовые операции, но и foundation-слой для inventory, integration и sync.

## Что сознательно оставлено на следующие этапы

- полноценные user-facing workflow для `inventory_sessions`;
- экран и жизненный цикл `integration_jobs`;
- реальная обработка `sync_batches` и `sync_events` в offline flow;
- tenant-aware RBAC уровнем выше `owner/worker`;
- полная OpenAPI детализация со схемами запросов/ответов.
