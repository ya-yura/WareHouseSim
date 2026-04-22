import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, LocationItem, SetupCompletionPayload } from "../lib/api";
import { getDefaultRoute, useSession } from "../lib/session";

const defaultLocations: SetupCompletionPayload["locations"] = [
  { code: "RCV-01", name: "Зона приемки", kind: "receiving" },
  { code: "A-01-01", name: "Основная ячейка хранения", kind: "storage" },
  { code: "PACK-01", name: "Упаковка и отгрузка", kind: "staging" }
];

const kindLabel: Record<LocationItem["kind"], string> = {
  receiving: "Приемка",
  storage: "Хранение",
  picking: "Отбор",
  staging: "Упаковка"
};

export function SetupPage() {
  const navigate = useNavigate();
  const { user, setup, login, replaceSetup } = useSession();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<SetupCompletionPayload>({
    warehouseName: user?.warehouseName ?? "Склад Старт",
    ownerFullName: user?.fullName ?? "",
    locations: defaultLocations,
    firstUser: {
      fullName: "Старший смены",
      email: "lead@company.ru",
      password: "demo1234",
      role: "admin"
    },
    sku: {
      skuCode: "SKU-001",
      barcode: "4607000099991",
      name: "Первый товар",
      unit: "шт",
      reorderPoint: 1
    }
  });

  useEffect(() => {
    void (async () => {
      try {
        const state = await api.getSetupState();
        replaceSetup(state);

        if (!state.needsSetup && user) {
          navigate(getDefaultRoute(user, state), { replace: true });
        }
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить состояние первого запуска");
      }
    })();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");

    try {
      const response = await api.completeSetup(form);
      login(response);
      setNotice("Первый запуск завершен. Контур готов к работе.");
      navigate(getDefaultRoute(response.user, response.setup), { replace: true });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось завершить первый запуск");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <section className="login-story surface-hero">
        <div className="brand-kicker">Первый запуск</div>
        <h1>Соберите рабочий слой склада за один проход</h1>
        <p className="hero-text">
          На этом шаге владелец завершает базовую конфигурацию: площадка получает имя, адресную сетку,
          первого участника команды и стартовый товар. После сохранения продукт переходит в рабочий режим.
        </p>

        <div className="promise-grid">
          <article className="promise-card">
            <strong>Склад на понятном языке</strong>
            <span>Коды и названия сразу будут видны всей смене без ручных пояснений.</span>
          </article>
          <article className="promise-card">
            <strong>Права без сюрпризов</strong>
            <span>Первый сотрудник получает только ту роль, которая нужна ему в реальной работе.</span>
          </article>
          <article className="promise-card">
            <strong>Минимум обязательных шагов</strong>
            <span>Только то, без чего система не сможет безопасно запуститься в бою.</span>
          </article>
        </div>

        {setup ? (
          <div className="signal-card">
            <span className="signal-label">Текущее состояние</span>
            <strong>{setup.status === "completed" ? "Первый запуск завершен" : "Контур еще достраивается"}</strong>
            <p>
              Не хватает: {setup.missing.length > 0 ? setup.missing.join(", ") : "критичных элементов не осталось"}.
            </p>
          </div>
        ) : null}
      </section>

      <form className="login-panel surface-card" onSubmit={(event) => void submit(event)}>
        <div className="panel-kicker">Wizard владельца</div>
        <h2>Завершите первый запуск</h2>
        <p className="muted">
          Все поля можно потом расширить на следующих этапах. Сейчас наша цель проста: довести контур до полностью
          работоспособного состояния без пустых справочников.
        </p>

        <label className="field">
          <span>Название склада</span>
          <input
            className="input"
            value={form.warehouseName}
            onChange={(event) => setForm({ ...form, warehouseName: event.target.value })}
          />
        </label>

        <label className="field">
          <span>Имя владельца</span>
          <input
            className="input"
            value={form.ownerFullName}
            onChange={(event) => setForm({ ...form, ownerFullName: event.target.value })}
          />
        </label>

        <div className="form-grid">
          {form.locations.map((location, index) => (
            <label key={location.code} className="field">
              <span>{kindLabel[location.kind]}</span>
              <input
                className="input"
                value={location.code}
                onChange={(event) => {
                  const nextLocations = [...form.locations];
                  nextLocations[index] = { ...location, code: event.target.value };
                  setForm({ ...form, locations: nextLocations });
                }}
              />
              <small className="field-hint">{location.name}</small>
            </label>
          ))}
        </div>

        <label className="field">
          <span>Первый сотрудник</span>
          <input
            className="input"
            value={form.firstUser.fullName}
            onChange={(event) =>
              setForm({
                ...form,
                firstUser: { ...form.firstUser, fullName: event.target.value }
              })
            }
            placeholder="Например Мария Иванова"
          />
        </label>

        <div className="form-grid">
          <label className="field">
            <span>Email сотрудника</span>
            <input
              className="input"
              value={form.firstUser.email}
              onChange={(event) =>
                setForm({
                  ...form,
                  firstUser: { ...form.firstUser, email: event.target.value }
                })
              }
            />
          </label>
          <label className="field">
            <span>Роль</span>
            <select
              className="input"
              value={form.firstUser.role}
              onChange={(event) =>
                setForm({
                  ...form,
                  firstUser: {
                    ...form.firstUser,
                    role: event.target.value as SetupCompletionPayload["firstUser"]["role"]
                  }
                })
              }
            >
              <option value="admin">Администратор</option>
              <option value="worker">Кладовщик</option>
            </select>
          </label>
        </div>

        <label className="field">
          <span>Пароль сотрудника</span>
          <input
            className="input"
            type="password"
            value={form.firstUser.password}
            onChange={(event) =>
              setForm({
                ...form,
                firstUser: { ...form.firstUser, password: event.target.value }
              })
            }
          />
        </label>

        <div className="form-grid">
          <label className="field">
            <span>Первый SKU</span>
            <input
              className="input"
              value={form.sku.skuCode}
              onChange={(event) => setForm({ ...form, sku: { ...form.sku, skuCode: event.target.value } })}
            />
          </label>
          <label className="field">
            <span>Штрихкод</span>
            <input
              className="input"
              value={form.sku.barcode}
              onChange={(event) => setForm({ ...form, sku: { ...form.sku, barcode: event.target.value } })}
            />
          </label>
        </div>

        <label className="field">
          <span>Название товара</span>
          <input
            className="input"
            value={form.sku.name}
            onChange={(event) => setForm({ ...form, sku: { ...form.sku, name: event.target.value } })}
          />
        </label>

        {error ? <div className="notice error">{error}</div> : null}
        {notice ? <div className="notice success">{notice}</div> : null}

        <button className="primary-button primary-button-wide" type="submit" disabled={loading}>
          {loading ? "Завершаем первый запуск..." : "Завершить первый запуск"}
        </button>
      </form>
    </div>
  );
}
