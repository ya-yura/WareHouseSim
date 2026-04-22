import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, Role } from "../lib/api";
import { getDefaultRoute, useSession } from "../lib/session";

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
      navigate(getDefaultRoute(response.user, response.setup), { replace: true });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось открыть продукт");
    } finally {
      setLoading(false);
    }
  };

  const useDemoAccount = (role: Role) => {
    if (role === "owner") {
      setEmail("admin@sklad.local");
      setPassword("demo1234");
      return;
    }

    if (role === "admin") {
      setEmail("lead@sklad.local");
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
          Владелец завершает первый запуск, администратор держит операционный ритм, а кладовщик работает по
          понятным действиям даже со смартфона.
        </p>

        <div className="promise-grid">
          <article className="promise-card">
            <strong>Роли не пересекаются случайно</strong>
            <span>Каждый видит только свои разделы и безопасный объем полномочий.</span>
          </article>
          <article className="promise-card">
            <strong>Сессия поднимается без ручной рутины</strong>
            <span>После обновления страницы доступ восстанавливается через refresh-контур.</span>
          </article>
          <article className="promise-card">
            <strong>Первый запуск под контролем владельца</strong>
            <span>Пока базовая конфигурация не завершена, система не пустит остальных внутрь.</span>
          </article>
        </div>

        <div className="credential-list">
          <div className="credential-card">
            <strong>Владелец</strong>
            <span>admin@sklad.local</span>
            <span>demo1234</span>
          </div>
          <div className="credential-card">
            <strong>Администратор</strong>
            <span>lead@sklad.local</span>
            <span>demo1234</span>
          </div>
          <div className="credential-card">
            <strong>Кладовщик</strong>
            <span>worker@sklad.local</span>
            <span>demo1234</span>
          </div>
        </div>
      </section>

      <form className="login-panel surface-card" onSubmit={submit}>
        <div className="panel-kicker">Вход в продукт</div>
        <h2>Откройте рабочий контур</h2>
        <p className="muted">
          Для демо-режима доступы уже готовы. Выберите роль и войдите в тот слой продукта, который нужен именно
          вам.
        </p>

        <div className="action-row">
          <button className="ghost-button" type="button" onClick={() => useDemoAccount("owner")}>
            Владелец
          </button>
          <button className="ghost-button" type="button" onClick={() => useDemoAccount("admin")}>
            Администратор
          </button>
          <button className="ghost-button" type="button" onClick={() => useDemoAccount("worker")}>
            Кладовщик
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
