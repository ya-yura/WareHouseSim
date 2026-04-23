# Stage 08 Report

## Что сделано

- inventory-контур доведен до управляемого lifecycle:
  - `draft`;
  - `in_progress`;
  - `paused`;
  - `completed`;
- добавлены полные и циклические сессии инвентаризации со scope:
  - весь склад;
  - выбранные адреса;
  - выбранные SKU;
  - список count-задач;
- owner/admin теперь могут фиксировать факт по строкам пересчета прямо из экрана `Остатки`;
- при закрытии сессии система:
  - проверяет полноту `full`-сессии;
  - блокирует повторное закрытие;
  - применяет корректировки остатков в одной транзакции;
  - пишет `movement` типа `count` и аудит;
- feed расхождений перестроен на закрытые сессии, чтобы владелец видел уже оформленные проблемы, а не черновой замер.

## Тесты И Проверка

Пройдены:

- `npm run build`
- `npm run verify`

В `verify` stage 08 входят:

- integration tests `domain-foundation`, `auth-rbac`, `master-data-imports`, `operations-receipt-putaway-moves`, `worker-picking-flow`, `inventory-reconciliation`;
- smoke inbound flow;
- smoke worker flow;
- smoke inventory flow `create session -> count -> close -> view discrepancy`.

## Артефакты Этапа

- обновленное руководство: [docs/user-guide.md](</O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md>)
- обновленные инварианты: [docs/stock-business-rules.md](</O:/Dev/sklad-start/products/sklad-start/docs/stock-business-rules.md>)
- обновленная поверхность API: [docs/api-surface.md](</O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md>)
