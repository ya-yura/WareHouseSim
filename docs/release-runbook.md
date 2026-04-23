# Release Runbook

## Что Нужно Перед Релизом

- актуальный `main` или согласованная release-ветка;
- настроенные secrets:
  - `JWT_SECRET`;
  - `METRICS_TOKEN`;
  - `DATABASE_URL`;
- доступ к staging host и Docker;
- успешный локальный `npm run ci:local`.

## Стандартный Порядок Релиза

1. Выполнить `npm ci`.
2. Выполнить `npm run ci:local`.
3. Проверить артефакты:
   - [acceptance-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-report.md>);
   - [dr-rehearsal-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/dr-rehearsal-report.md>).
4. Если staging secrets настроены, запустить GitHub workflow `Staging Deploy`.
5. На staging проверить:
   - `GET /api/health`;
   - `GET /api/readiness`;
   - `GET /api/metrics` с `METRICS_TOKEN`;
   - owner login;
   - worker bootstrap;
   - acceptance smoke по [pilot-checklist.md](</O:/Dev/sklad-start/products/sklad-start/docs/pilot-checklist.md>).

## Локальный Staging-Эквивалент

```bash
npm ci
npm run verify
npm run dr:rehearsal
```

`npm run verify` собирает приложения, поднимает compose-контур, запускает integration tests, smoke и полный acceptance journey.

## Параметры Окружения

- `JWT_SECRET` обязателен для production и не должен оставаться placeholder-значением.
- `METRICS_TOKEN` рекомендуется всегда задавать в staging/production, чтобы не оставлять `/api/metrics` открытым.
- `COOKIE_SECURE=true` обязателен для HTTPS-контуров.
- `LOG_LEVEL=info` достаточно для пилота; `debug` включать только на короткое время.

## Rollback

1. Остановить выкладку новой версии.
2. Вернуть предыдущий compose/image tag.
3. Выполнить `docker compose up -d`.
4. Повторить:
   - `GET /api/health`;
   - `GET /api/readiness`;
   - owner login;
   - worker bootstrap.
5. Если проблема в миграции данных, не откатывать БД вручную без предварительного backup/restore плана из [backup-restore-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/backup-restore-runbook.md>).

## Pilot UAT

1. Подготовить демо-tenant или новый pilot-tenant.
2. Владелец проходит setup wizard.
3. Администратор импортирует каталог и адреса.
4. Кладовщик выполняет приемку, сборку и offline sync.
5. Владелец проверяет inventory discrepancy, audit и отчеты.
6. Фиксация результатов идет в [acceptance-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-report.md>).
