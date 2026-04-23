# Domain Data Model

Этот документ фиксирует состояние доменного и data-foundation слоя после stage 11.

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
| `inventory_session` | Рабочий flow готов | Есть полные и циклические сессии, lifecycle, scope и безопасное закрытие |
| `inventory_count_line` | Рабочий flow готов | Строки пересчета фиксируют факт, дельту, автора и корректирующее движение |
| `generated_artifact` | Рабочий flow готов | Сохраняет PDF-этикетки и позволяет повторно скачать уже сформированный файл |
| `device` | Рабочий flow готов | Устройство кладовщика фиксируется в sync history с `platform`, `app_version` и `last_seen_at` |
| `sync_batch` | Рабочий flow готов | Batch хранит `checkpoint`, `ack_checkpoint`, summary, app version и технический статус отправки |
| `sync_event` | Рабочий flow готов | События sync хранят исходный payload, sequence, статус `acked/replayed/conflict/retryable` и результат обработки |
| `integration_endpoint` | Рабочий flow готов | 1С connector хранит transport, base URL, retry-политику и alias-based mapping settings |
| `integration_job` | Рабочий flow готов | Журнал обмена хранит request/response payload, `attempts`, `processed_at`, `dead_letter` и код последней ошибки |

## Явные инварианты

- `locations`: уникальность `code` внутри склада сохраняется.
- `stock_balances`: количество не может быть отрицательным.
- `tasks`: `planned_quantity >= 0`, `completed_quantity >= 0`, `completed_quantity <= planned_quantity`.
- `tasks`: `source_location_id` и `target_location_id` не могут совпадать.
- `sku_barcodes`: один и тот же код не может принадлежать двум SKU в пределах склада.
- `movements`: появился отдельный `idempotency_key` для дедупликации клиентских операций.
- `inventory_sessions`: lifecycle ограничен переходами `draft -> in_progress -> paused -> in_progress -> completed`.
- `inventory_count_lines`: строка может быть закрыта корректировкой только один раз, повторное закрытие сессии блокируется статусом.
- `generated_artifacts`: в выдачу и скачивание попадают только `ready`-артефакты с непустым бинарным содержимым.
- `devices`: одно устройство может повторно объявляться через upsert без потери истории batch-отправок.
- `sync_batches`: batch хранит исходный `checkpoint` и отдельно подтвержденный `ack_checkpoint`, чтобы клиент видел реальную границу подтверждения.
- `sync_events`: статус ограничен набором `acked`, `replayed`, `conflict`, `retryable`.
- `sync_events`: дедупликация повторной доставки строится на связке `device_id + client_event_id` и advisory lock при обработке.
- `integration_jobs`: статус ограничен `pending`, `processing`, `completed`, `failed`, `manual_retry`.
- `integration_jobs`: `dead_letter = TRUE` означает, что автоматические retry исчерпаны и нужен ручной resend.

## Что уже соответствует ТЗ лучше, чем раньше

- tenancy больше не подразумевается неявно через один `warehouse_id`;
- barcode-модель выделена в отдельную сущность, а не “прилипла” только к `skus`;
- inventory-сущности доведены до user-facing workflow без переписывания общего UI-контура;
- печать вынесена в отдельную сущность артефакта, а не строится на временных файловых ссылках;
- audit/reporting слой теперь умеет связывать событие с SKU и документом даже для операций и артефактов;
- offline-first sync стал не заготовкой, а рабочим контуром с подтверждаемыми batch и history для владельца;
- integration foundation больше не просто хранит seed-строки: 1С connector реально ведет jobs, retry и manual resend;
- появился migration runner с таблицей `schema_migrations`;
- seed теперь заполняет не только базовые операции, но и foundation-слой для inventory, integration и sync.

## Что сознательно оставлено на следующие этапы

- tenant-aware RBAC уровнем выше `owner/worker`;
- полная OpenAPI детализация со схемами запросов/ответов.
