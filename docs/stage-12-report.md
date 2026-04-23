# Stage 12 Report

## Что Сделано

- закрыт security baseline:
  - password policy;
  - refresh rotation с invalidation старого token;
  - revoke refresh sessions при критичных изменениях пользователя;
  - write burst и auth burst limits;
  - validation errors теперь отдаются как `400`;
- добавлен observability-минимум:
  - structured JSON logs;
  - `X-Request-Id`, `X-Trace-Id`, `traceparent`;
  - `GET /api/health`;
  - `GET /api/readiness`;
  - `GET /api/metrics`;
- оформлен локальный CI-equivalent:
  - `npm run verify`;
  - `npm run dr:rehearsal`;
  - `npm run ci:local`;
- добавлены GitHub workflows:
  - `.github/workflows/ci.yml`;
  - `.github/workflows/staging-deploy.yml`;
- оформлены release и pilot-документы:
  - [release-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/release-runbook.md>);
  - [backup-restore-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/backup-restore-runbook.md>);
  - [acceptance-criteria.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-criteria.md>);
  - [pilot-checklist.md](</O:/Dev/sklad-start/products/sklad-start/docs/pilot-checklist.md>).

## Тесты И Проверка

Stage 12 добавляет в verify:

- `security-observability.integration.test.ts`;
- полный acceptance journey через `scripts/acceptance.mjs`.

Отдельно доступен DR rehearsal:

```bash
npm run dr:rehearsal
```

## Артефакты Этапа

- security middleware: [apps/api/src/security.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/security.ts)
- observability layer: [apps/api/src/observability.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/observability.ts)
- acceptance journey: [scripts/acceptance.mjs](/O:/Dev/sklad-start/products/sklad-start/scripts/acceptance.mjs)
- DR rehearsal: [scripts/dr-rehearsal.mjs](/O:/Dev/sklad-start/products/sklad-start/scripts/dr-rehearsal.mjs)
