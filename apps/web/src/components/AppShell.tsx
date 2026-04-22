import { ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSession } from "../lib/session";

const roleLabel = {
  owner: "Владелец склада",
  admin: "Администратор склада",
  worker: "Оператор смены"
} as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useSession();
  const location = useLocation();

  const navItems =
    user?.role === "worker"
      ? [
          { to: "/worker", label: "Моя смена", shortLabel: "Работа", caption: "Один экран для действий на складе" },
          { to: "/tasks", label: "Мои задания", shortLabel: "Задачи", caption: "Что нужно сделать сейчас и что уже закрыто" },
          { to: "/stock", label: "Остатки", shortLabel: "Остатки", caption: "Быстрый просмотр по товару и ячейке" }
        ]
      : [
          { to: "/", label: "Сегодня", shortLabel: "Дом", caption: "Приоритеты, риски и последние движения" },
          { to: "/tasks", label: "Операции", shortLabel: "Задачи", caption: "Все задания смены и управление потоком" },
          { to: "/worker", label: "Исполнение", shortLabel: "Работа", caption: "Мобильный сценарий для склада и приемки" },
          { to: "/stock", label: "Остатки", shortLabel: "Остатки", caption: "Где и сколько лежит прямо сейчас" },
          { to: "/catalog", label: "Основа", shortLabel: "База", caption: "Товары, адреса и команда без лишних настроек" },
          { to: "/import", label: "Импорт", shortLabel: "Импорт", caption: "Быстрый старт каталога из CSV" },
          ...(user?.role === "owner"
            ? [{ to: "/audit", label: "История", shortLabel: "Аудит", caption: "Кто и что сделал, без догадок" }]
            : [])
        ];

  const currentItem = navItems.find((item) => item.to === location.pathname) ?? navItems[0];
  const dockItems = navItems.slice(0, Math.min(navItems.length, 4));

  return (
    <div className="app-shell">
      <div className="shell-glow shell-glow-one" />
      <div className="shell-glow shell-glow-two" />

      <header className="masthead-card">
        <div className="masthead-brand">
          <div className="brand-monogram">SS</div>
          <div className="brand-copy">
            <div className="brand-kicker">Склад Старт</div>
            <h1>{currentItem?.label ?? user?.warehouseName}</h1>
            <p>{currentItem?.caption ?? "Простой склад, который начинает работать в первый день."}</p>
          </div>
        </div>

        <div className="masthead-side">
          <div className="identity-chip">
            <span className="identity-caption">Площадка</span>
            <strong>{user?.warehouseName}</strong>
            <small>{user ? `${user.fullName} · ${roleLabel[user.role]}` : ""}</small>
          </div>

          <button className="ghost-button" onClick={() => void logout()}>
            Выйти
          </button>
        </div>
      </header>

      <nav className="segment-strip">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => (isActive ? "segment-pill active" : "segment-pill")}
          >
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <main className="shell-content">{children}</main>

      <nav className="mobile-dock">
        {dockItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => (isActive ? "dock-link active" : "dock-link")}
          >
            <span className="dock-label">{item.shortLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
