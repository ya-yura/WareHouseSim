# Acceptance Criteria

Источник: раздел `Приемочные критерии` из [ЗАДАНИЕ.md](/O:/Dev/sklad-start/%D0%97%D0%90%D0%94%D0%90%D0%9D%D0%98%D0%95.md).

## Единый Список

| Объект приемки | Критерий | Чем подтверждаем в MVP |
| --- | --- | --- |
| Развертывание | Новый tenant поднимается без ручной правки кода | `docker compose`, `npm run verify`, GitHub workflow `CI` |
| Первичная настройка | Склад, адреса, пользователи и импорт номенклатуры укладываются в `<= 2 часа` | `setup wizard` + acceptance journey |
| Time-to-first-value | Первая реальная операция выполняется `<= 1 рабочего дня` | owner setup + receipt flow в acceptance |
| Android offline | Работа продолжается офлайн, потом корректно догружается | `sync/batches`, integration tests stage 10, acceptance offline step |
| 1С интеграция | Базовые документы и факты обмениваются без ручного редактирования payload | stage 11/12 integration tests + acceptance 1C flow |
| Аудит | Любое изменение остатков, задания и статуса пользователя попадает в audit trail | `audit_events`, filtered audit export |
| Безопасность | Секреты не коммитятся как production values, RBAC покрыт, password policy и refresh rotation включены | config validation, stage 12 tests, release secrets policy |
| Эксплуатация | Есть runbooks, backup/restore и rehearsal | [release-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/release-runbook.md>), [backup-restore-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/backup-restore-runbook.md>), `npm run dr:rehearsal` |
| Поддержка | Есть FAQ/onboarding/escalation map для пилота | [user-guide.md](</O:/Dev/sklad-start/products/sklad-start/docs/user-guide.md>) + [pilot-checklist.md](</O:/Dev/sklad-start/products/sklad-start/docs/pilot-checklist.md>) |

## Обязательные Артефакты Приемки

- [acceptance-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/acceptance-report.md>)
- [dr-rehearsal-report.md](</O:/Dev/sklad-start/products/sklad-start/docs/dr-rehearsal-report.md>)
- [pilot-checklist.md](</O:/Dev/sklad-start/products/sklad-start/docs/pilot-checklist.md>)
- [release-runbook.md](</O:/Dev/sklad-start/products/sklad-start/docs/release-runbook.md>)
