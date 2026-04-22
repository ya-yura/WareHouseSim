# Промпт 12. Безопасность, наблюдаемость, CI/CD и приемка MVP

Цель этапа: довести продукт до состояния, где его можно уверенно пилотировать и сопровождать.

Сделай:

- закрой обязательный security baseline: безопасное хранение секретов, ограничения write bursts, object-level authorization, парольную политику, refresh rotation, аудит админ-действий;
- добавь observability-минимум: structured logs, ключевые бизнес- и сервисные метрики, health/readiness, базовые traces или их совместимый proxy-слой;
- оформи CI/CD pipeline для build, tests, image build, smoke и deploy в staging;
- добавь backup/restore runbook и проверяемую стратегию RPO/RTO для MVP;
- оформи приемочные сценарии по разделу `Приемочные критерии` из ТЗ;
- обнови release documentation: как поднять продукт, как проверить, как откатить, как провести пилотный UAT.

Финальный результат этапа должен дать:

- единый список acceptance criteria;
- понятный release checklist;
- воспроизводимый verify pipeline;
- комплект документации для пилота.

Обязательные проверки:

- полный `npm run verify`;
- прогон CI локально или в staging-эквиваленте;
- ручной smoke по основным user journeys owner + worker;
- фиксация результатов в отдельном acceptance report.

Документация:

- обнови `README.md`, `docs/README.md`, `docs/user-guide.md`;
- добавь release-runbook, acceptance-report и pilot-checklist.

Commit suggestion:

- `feat(stage-12): finalize security observability and release readiness`
