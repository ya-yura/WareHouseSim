# Stage 05 Report

## Что сделано

- master data расширен до полноценного CRUD/update flow для:
  - склада через `GET/PATCH /api/warehouse`;
  - товаров и штрихкодов через `GET/POST/PATCH /api/skus`;
  - адресов через `GET/POST/PATCH /api/locations`;
  - пользователей через `GET/POST/PATCH /api/users`.
- добавлена пакетная генерация адресов `POST /api/locations/bulk-generate` по шаблону `zone / row / shelf / bin`;
- импорт каталога переведен на двухшаговый сценарий:
  - `POST /api/skus/import/preview`;
  - `POST /api/skus/import`;
- импорт теперь умеет:
  - принимать CSV и XLSX на web-слое;
  - показывать validation report;
  - валидировать конфликты SKU/штрихкодов и неверные единицы измерения;
  - применять только валидные строки;
  - отдавать reject-отчет в CSV.
- UI `Основа` и `Импорт` перестроены под рабочее сопровождение живой базы, а не только под первичное наполнение;
- web-контейнер переведен с `nginx` на встроенный Node static server, чтобы сборка не зависела от дополнительного flaky pull.

## Тесты и проверка

Пройдены:

- `npm run build`
- `npm run verify`

В `verify` входят:

- integration tests `domain-foundation`, `auth-rbac`, `master-data-imports`;
- smoke-проверка логина владельца и кладовщика;
- smoke bulk generation адресов;
- smoke маршрутов owner shell.

Последний успешный smoke подтвердил:

- `bulkLocationsCreated = 4`;
- `ownerRoutesChecked = 7`;
- `workerTasks = 5`.

## Артефакты этапа

- шаблоны импорта: [docs/import-templates/README.md](</O:/Dev/sklad-start/products/sklad-start/docs/import-templates/README.md>)
- CSV-шаблон: [docs/import-templates/sku-import-template.csv](</O:/Dev/sklad-start/products/sklad-start/docs/import-templates/sku-import-template.csv>)
- XLSX-шаблон: [docs/import-templates/sku-import-template.xlsx](</O:/Dev/sklad-start/products/sklad-start/docs/import-templates/sku-import-template.xlsx>)
