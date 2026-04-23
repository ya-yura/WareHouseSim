# Backup And Restore Runbook

## Цель

Для MVP принимаем стратегию:

- `RPO`: до 24 часов для полного бэкапа PostgreSQL;
- `RTO`: до 60 минут на восстановление pilot-контурa;
- обязательный rehearsal перед пилотом и после существенных изменений release-контура.

## Что Резервируется

- PostgreSQL база `sklad_start`;
- generated artifacts, если они вынесены во внешний volume/object storage;
- compose/env-конфигурация staging.

## Минимальный Backup Recipe

```bash
docker compose exec -T postgres sh -lc "pg_dump -U postgres -d sklad_start" > sklad_start.backup.sql
```

Для production/staging вместо локального файла используйте защищенное хранилище и отдельную retention policy.

## Restore Recipe

```bash
docker compose exec -T postgres sh -lc "dropdb -U postgres --if-exists sklad_start_restore_check && createdb -U postgres sklad_start_restore_check"
docker compose exec -T postgres sh -lc "psql -U postgres -d sklad_start_restore_check" < sklad_start.backup.sql
docker compose exec -T postgres sh -lc "psql -U postgres -d sklad_start_restore_check -t -A -c \"select count(*) from schema_migrations\""
```

После проверки временную БД нужно удалить:

```bash
docker compose exec -T postgres sh -lc "dropdb -U postgres --if-exists sklad_start_restore_check"
```

## Автоматизированный Rehearsal

```bash
npm run dr:rehearsal
```

Скрипт:

- снимает `pg_dump`;
- поднимает временную БД `sklad_start_restore_check`;
- восстанавливает dump;
- проверяет количество миграций и активных пользователей;
- пишет:
  - [dr-rehearsal-report.json](</O:/Dev/sklad-start/products/sklad-start/docs/dr-rehearsal-report.json>);
  - [dr-rehearsal-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/dr-rehearsal-report.md>).

## Когда Останавливать Восстановление

- backup не читается или неполный;
- число миграций в restore DB меньше ожидаемого;
- отсутствуют пользователи или критические warehouse entities;
- staging secrets или compose-конфигурация расходятся с целевым контуром.

## После Успешного Restore

1. Проверить `GET /api/health`.
2. Проверить `GET /api/readiness`.
3. Выполнить owner login.
4. Проверить worker bootstrap.
5. Зафиксировать результат rehearsal в [acceptance-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-report.md>) и release checklist.
