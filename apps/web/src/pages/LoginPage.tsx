import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

export function LoginPage() {
  const navigate = useNavigate();
  const { login } = useSession();
  const [email, setEmail] = useState("admin@sklad.local");
  const [password, setPassword] = useState("demo1234");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await api.login({ email, password });
      login(response);
      navigate(response.user.role === "owner" ? "/" : "/worker");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось открыть продукт");
    } finally {
      setLoading(false);
    }
  };

  const useDemoAccount = (role: "owner" | "worker") => {
    if (role === "owner") {
      setEmail("admin@sklad.local");
      setPassword("demo1234");
      return;
    }

    setEmail("worker@sklad.local");
    setPassword("demo1234");
  };

  return (
    <div className="login-shell">
      <section className="login-story surface-hero">
        <div className="brand-kicker">Склад Старт</div>
        <h1>Склад, который начинает работать в первый день</h1>
        <p className="hero-text">
          Без тяжелой WMS, без длинного внедрения и без ощущения, что команда должна учиться новой профессии.
          Владелец видит приоритеты, оператор действует со смартфона, а система говорит простым русским языком.
        </p>

        <div className="promise-grid">
          <article className="promise-card">
            <strong>Понятно с первого экрана</strong>
            <span>Интерфейс говорит о действии, а не о настройках.</span>
          </article>
          <article className="promise-card">
            <strong>Смена ведется со смартфона</strong>
            <span>Основной сценарий заточен под большой палец и плохую связь.</span>
          </article>
          <article className="promise-card">
            <strong>Единая операционная картина</strong>
            <span>Товары, ячейки, задания и остатки не живут в разных мирах.</span>
          </article>
        </div>

        <div className="credential-list">
          <div className="credential-card">
            <strong>Режим владельца</strong>
            <span>admin@sklad.local</span>
            <span>demo1234</span>
          </div>
          <div className="credential-card">
            <strong>Режим оператора</strong>
            <span>worker@sklad.local</span>
            <span>demo1234</span>
          </div>
        </div>
      </section>

      <form className="login-panel surface-card" onSubmit={submit}>
        <div className="panel-kicker">Вход в продукт</div>
        <h2>Откройте рабочий контур</h2>
        <p className="muted">
          Для демо-режима доступы уже подставлены. Можно сразу открыть владелецкий кабинет или мобильный режим
          оператора.
        </p>

        <div className="action-row">
          <button className="ghost-button" type="button" onClick={() => useDemoAccount("owner")}>
            Владелец
          </button>
          <button className="ghost-button" type="button" onClick={() => useDemoAccount("worker")}>
            Оператор
          </button>
        </div>

        <label className="field">
          <span>Email</span>
          <input
            className="input"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@company.ru"
          />
        </label>

        <label className="field">
          <span>Пароль</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Введите пароль"
          />
        </label>

        {error ? <div className="notice error">{error}</div> : null}

        <button className="primary-button primary-button-wide" type="submit" disabled={loading}>
          {loading ? "Открываем систему..." : "Войти в Склад Старт"}
        </button>
      </form>
    </div>
  );
}
