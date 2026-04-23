# Pilot Checklist

## До Пилота

- [ ] Выполнен `npm run ci:local`
- [ ] Проверен [acceptance-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-report.md>)
- [ ] Проверен [dr-rehearsal-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/dr-rehearsal-report.md>)
- [ ] На staging заданы `JWT_SECRET`, `METRICS_TOKEN`, `DATABASE_URL`
- [ ] `COOKIE_SECURE=true` на HTTPS-контуре

## Подготовка Клиента

- [ ] Создан tenant клиента
- [ ] Согласованы owner/admin/worker учетные записи
- [ ] Подготовлен CSV/XLSX каталог
- [ ] Подготовлена адресная сетка склада
- [ ] Проверен сценарий 1С exchange или подтвержден режим `mock`

## UAT Сценарии

- [ ] Owner проходит setup wizard
- [ ] Admin импортирует каталог
- [ ] Admin генерирует адреса bulk flow
- [ ] Admin создает worker
- [ ] Выполняется приемка
- [ ] Выполняется размещение или перемещение
- [ ] Worker завершает pick task
- [ ] Оффлайн batch уходит после reconnect
- [ ] Инвентаризация закрывается с корректировкой
- [ ] Печатается label PDF
- [ ] Audit export скачивается
- [ ] Reports overview и CSV export открываются
- [ ] 1С catalog/document/fact exchange проходит без ручной правки payload

## После Пилота

- [ ] Собран feedback owner/admin/worker
- [ ] Зафиксированы интеграционные ограничения
- [ ] Обновлены acceptance report и backlog
- [ ] Решено, что требуется для paid rollout
