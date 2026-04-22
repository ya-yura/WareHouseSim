# Stage 06 Report

## Что сделано

- inbound-контур доведен до полного сценария:
  - приемка по документу;
  - приемка без документа;
  - размещение из приемки в адресное хранение;
  - внутренние перемещения между ячейками;
- задания теперь умеют хранить receipt metadata:
  - `documentNumber`;
  - `documentDate`;
  - `counterparty`;
  - `sourceLabel`;
  - `receiptMode`;
- исполнение операций переведено в единый service-layer с транзакционным обновлением остатков, движений и аудита;
- добавлены advisory lock'и и идемпотентность через `clientOperationId`;
- UI owner и worker подсказывает допустимые source/target ячейки и показывает контекст документа прямо в рабочем потоке;
- offline-очередь отделяет сетевые сбои от бизнес-конфликтов и не переотправляет 4xx как будто это проблема связи.

## Тесты И Проверка

Пройдены:

- `npm run build`
- `npm run verify`

В `verify` stage 06 входят:

- integration tests `domain-foundation`, `auth-rbac`, `master-data-imports`, `operations-receipt-putaway-moves`;
- smoke-сценарий `receipt -> putaway -> move`;
- прежние smoke-проверки логина, dashboard, owner shell и worker bootstrap.

## Артефакты Этапа

- правила по остаткам и конфликтам: [docs/stock-business-rules.md](</O:/Dev/sklad-start/products/sklad-start/docs/stock-business-rules.md>)
- обновленное руководство: [docs/user-guide.md](</O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md>)
- обновленная поверхность API: [docs/api-surface.md](</O:/Dev/sklad-start/products/sklad-start/docs/api-surface.md>)
