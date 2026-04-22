# Атомарные промпты для поэтапной сборки `Склад Старт`

Этот каталог превращает [ЗАДАНИЕ.md](</O:/Dev/sklad-start/ЗАДАНИЕ.md>) в последовательность рабочих итераций, где
каждый следующий шаг достраивает уже работающий продукт, а не ломает и не переписывает его целиком.

## Важная исполнительная оговорка

В ТЗ рекомендованы `Kotlin + Spring Boot + Android`, но в текущем продукте уже существует рабочая и проверяемая
база на `TypeScript + Express + React/Vite + PostgreSQL`. Поскольку ваша цель — собирать продукт послойно и держать
его рабочим на каждом шаге, этот набор промптов использует **эволюционный маршрут**:

- сохранить текущий working baseline;
- довести MVP до полной эксплуатационной готовности;
- усиливать архитектуру, тестирование, офлайн-контур и интеграции без большого rewrite;
- нативный Android рассматривать как следующую волну после стабилизации MVP, а не как стартовую миграцию.

Это не отменяет продуктовые границы из ТЗ, а снижает риск и удерживает требование “всё должно работать всегда”.

## Как использовать

1. Открывайте новый диалог для каждого следующего файла.
2. Передавайте агенту текст соответствующего промпта целиком.
3. Не перепрыгивайте через этапы.
4. Запускайте следующий этап только после зелёного `npm run verify`.
5. После каждой существенной итерации делайте commit и push.
6. Если внешний push невозможен из среды, допускается только локальный commit с явным описанием блокера.

## Последовательность

- [00-operating-contract.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/00-operating-contract.md>) — общие правила работы, запреты, критерии готовности каждого шага
- [01-workspace-and-repo.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/01-workspace-and-repo.md>) — изоляция продукта, отдельный git-контур, контейнерный baseline, verify-контур
- [02-domain-and-data-foundation.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/02-domain-and-data-foundation.md>) — доменная модель, схема БД, миграции, seed и сервисный каркас
- [03-auth-rbac-and-tenant-setup.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/03-auth-rbac-and-tenant-setup.md>) — аутентификация, роли, tenant/setup, guardrails доступа
- [04-owner-shell-and-dashboard.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/04-owner-shell-and-dashboard.md>) — каркас кабинета владельца, dashboard, сценарий первого запуска
- [05-master-data-and-imports.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/05-master-data-and-imports.md>) — товары, штрихкоды, склады, ячейки, пользователи, CSV/Excel импорт
- [06-receipt-putaway-and-moves.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/06-receipt-putaway-and-moves.md>) — приемка, размещение, перемещения и защита остатков
- [07-picking-and-worker-flow.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/07-picking-and-worker-flow.md>) — задания, мобильный контур кладовщика, сборка и исполнение смены
- [08-inventory-and-reconciliation.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/08-inventory-and-reconciliation.md>) — полная и циклическая инвентаризация, расхождения, закрытие сессий
- [09-labels-audit-and-reporting.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/09-labels-audit-and-reporting.md>) — печать этикеток, аудит, отчеты и аналитика расхождений
- [10-offline-sync-and-resilience.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/10-offline-sync-and-resilience.md>) — офлайн-очередь, sync batches, retry, конфликтология
- [11-1c-integration-and-jobs.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/11-1c-integration-and-jobs.md>) — базовая двусторонняя интеграция с 1С, jobs, retries, reconciliation
- [12-security-observability-and-release.md](</O:/Dev/sklad-start/products/sklad-start/docs/build-prompts/12-security-observability-and-release.md>) — безопасность, наблюдаемость, CI/CD, приемка, release-runbook

## Общий минимум проверки после каждого этапа

```bash
npm install
npm run verify
```

Если этап добавляет новый контур тестирования, он должен быть встроен в общий verify-пайплайн либо явно вызываться
дополнительно и документироваться в `README.md` и `docs`.
