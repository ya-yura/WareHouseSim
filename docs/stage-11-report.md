# Stage 11 Report

## Что Сделано

- добавлен рабочий `1C connector` с transport-режимами `mock`, `http_service`, `odata`;
- alias-based mapping теперь умеет импортировать catalog payload и warehouse documents без жесткой привязки к одной схеме 1С;
- импорт документов `receipt` и `transfer` создает warehouse tasks с идемпотентной защитой от повторного применения;
- экспорт фактов исполнения строится по `movements` и отправляет во внешний exchange:
  - `receipt`;
  - `transfer`;
  - `inventory_adjustment`;
- integration jobs получили полноценный lifecycle с `attempts`, `manual_retry`, `dead_letter` и ручным `Retry`;
- owner/admin экран `Импорт` теперь содержит и connector settings, и журнал jobs, и запуск 1С import/export flow.

## Тесты И Проверка

Пройдены:

- `npm run build --workspace sklad-start-api`
- `npm run build --workspace sklad-start-web`
- `npm run test:integration --workspace sklad-start-api`
- `node ./scripts/smoke.mjs`

Stage 11 добавляет в verify:

- contract tests на mapping catalog/document payload'ов;
- integration test на retry/manual resend для fact export job;
- smoke-сценарий `1C catalog import -> fact export -> integration jobs list`.

## Артефакты Этапа

- новый service-layer: [apps/api/src/services/onec.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/services/onec.ts)
- новые runtime routes: [apps/api/src/routes/integrations.ts](/O:/Dev/sklad-start/products/sklad-start/apps/api/src/routes/integrations.ts)
- обновленный экран обмена: [apps/web/src/pages/ImportPage.tsx](/O:/Dev/sklad-start/products/sklad-start/apps/web/src/pages/ImportPage.tsx)
- границы MVP-интеграции: [docs/1c-integration-boundaries.md](</O:/Dev/sklad-start/products/sklad-start/docs/1c-integration-boundaries.md>)
