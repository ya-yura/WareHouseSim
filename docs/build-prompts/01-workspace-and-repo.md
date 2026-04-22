# Промпт 01. Изолированный workspace, контейнер и отдельный git-контур

Продолжай развитие `Склад Старт` только внутри `products/sklad-start`.

Цель этапа: сделать продукт полностью автономным как рабочий контур, чтобы дальше все итерации шли в изолированной
папке, изолированном контейнере и отдельном git-репозитории.

Сделай:

- проверь и доведи до ума `docker-compose.yml`, чтобы у продукта был независимый compose project name и отдельный workspace-контейнер;
- убедись, что `README.md` описывает запуск runtime-контура и workspace-контура;
- доведи до рабочего состояния единый verify-пайплайн: build + container up + smoke health/login/dashboard;
- если внутри `products/sklad-start` еще нет отдельного `.git`, инициализируй независимый репозиторий продукта;
- создай рабочую ветку с префиксом `codex/`;
- попробуй привязать отдельный remote-репозиторий для этого продукта;
- если remote создать нельзя из-за отсутствия доступа или инструмента, все равно оформи локальный repo и ветку, затем явно задокументируй blocker в `docs`.

Не делай на этом этапе:

- крупных доменных изменений;
- переписывания backend/frontend;
- новых бизнес-фич, кроме тех, что нужны для стабильного baseline.

Обязательные артефакты:

- автономный `.gitignore` и `.dockerignore`;
- скрипты `npm run verify`, `npm run docker:up`, `npm run docker:down`;
- документ с описанием статуса отдельного git-контура и правилами коммитов;
- обновленный `README.md`.

Обязательные проверки:

- `npm install`
- `npm run build`
- `npm run verify`
- `docker compose --profile workspace up -d workspace`

Commit suggestion:

- `chore(stage-01): isolate workspace and verification baseline`
