import { ReactNode, useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../lib/session";

type ShellNotificationTone = "neutral" | "success" | "warning" | "danger";

type ShellNotification = {
  id: string;
  title: string;
  text: string;
  tone: ShellNotificationTone;
  at: string;
};

type ApiShellEvent = {
  type: "success" | "error";
  path: string;
  message?: string;
  status?: number;
  at: string;
};

const roleLabel = {
  owner: "Владелец склада",
  admin: "Администратор склада",
  worker: "Оператор смены"
} as const;

function nowIso() {
  return new Date().toISOString();
}

function mapApiPathToSection(path: string) {
  if (path.startsWith("/dashboard")) return "Сегодня";
  if (path.startsWith("/analytics")) return "Аналитика";
  if (path.startsWith("/tasks")) return "Операции";
  if (path.startsWith("/worker")) return "Исполнение";
  if (path.startsWith("/stock")) return "Остатки";
  if (path.startsWith("/skus") || path.startsWith("/locations") || path.startsWith("/users")) return "Основа";
  if (path.startsWith("/audit")) return "История";
  if (path.startsWith("/setup")) return "Первый запуск";
  if (path.startsWith("/auth")) return "Сессия";
  return "Контур данных";
}

function formatTime(value: string | null) {
  if (!value) {
    return "ещё не обновляли";
  }

  return new Date(value).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useSession();
  const location = useLocation();
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<ShellNotification[]>([]);

  const navItems =
    user?.role === "worker"
      ? [
          { to: "/worker", label: "Моя смена", shortLabel: "Работа", caption: "Один экран для действий на складе" },
          { to: "/tasks", label: "Мои задания", shortLabel: "Задачи", caption: "Что нужно сделать сейчас и что уже закрыто" },
          { to: "/stock", label: "Остатки", shortLabel: "Остатки", caption: "Быстрый просмотр по товару и ячейке" }
        ]
      : [
          { to: "/", label: "Сегодня", shortLabel: "Дом", caption: "Приоритеты, риски и следующие действия за 15 секунд" },
          { to: "/analytics", label: "Аналитика", shortLabel: "BI", caption: "Срезы по usage, API, sync, интеграциям и команде" },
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

  const pushNotification = (notification: Omit<ShellNotification, "id">) => {
    setNotifications((previous) => {
      const nextItem = {
        id: `${notification.at}:${notification.title}`,
        ...notification
      };
      const deduped = previous.filter(
        (item) => !(item.title === nextItem.title && item.text === nextItem.text)
      );
      return [nextItem, ...deduped].slice(0, 4);
    });
  };

  useEffect(() => {
    if (!user || user.role === "worker") {
      return;
    }

    if (user.role === "owner") {
      pushNotification({
        title: "Контур владельца открыт",
        text: "Смотрите сначала на следующий шаг, а не на весь массив цифр сразу.",
        tone: "neutral",
        at: nowIso()
      });
      return;
    }

    pushNotification({
      title: "Контур администратора открыт",
      text: "Первый запуск и история действий остаются в owner-only зоне.",
      tone: "neutral",
      at: nowIso()
    });
  }, [user?.role]);

  useEffect(() => {
    if (!user || location.pathname === "/login") {
      return;
    }

    void api.trackAnalyticsEvent({
      category: "ux",
      eventName: "page.view",
      route: location.pathname,
      pageKey: currentItem?.label ?? location.pathname,
      metadata: {
        title: currentItem?.label ?? location.pathname,
        caption: currentItem?.caption ?? null
      }
    }).catch(() => undefined);
  }, [currentItem?.caption, currentItem?.label, location.pathname, user?.id]);

  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      pushNotification({
        title: "Связь восстановлена",
        text: "Данные снова обновляются напрямую из рабочего контура.",
        tone: "success",
        at: nowIso()
      });
    };

    const goOffline = () => {
      setIsOnline(false);
      pushNotification({
        title: "Связь нестабильна",
        text: "Пока интернет недоступен, не доверяйте устаревшему снимку без перепроверки.",
        tone: "warning",
        at: nowIso()
      });
    };

    const handleApiEvent = (event: Event) => {
      const detail = (event as CustomEvent<ApiShellEvent>).detail;

      if (!detail) {
        return;
      }

      if (detail.type === "success") {
        setLastSyncAt(detail.at);
        return;
      }

      pushNotification({
        title: `Не удалось обновить раздел «${mapApiPathToSection(detail.path)}»`,
        text: detail.message ?? "Система сохранила отказ и ждет следующей попытки обновления.",
        tone: "danger",
        at: detail.at
      });
    };

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    window.addEventListener("sklad:api", handleApiEvent as EventListener);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("sklad:api", handleApiEvent as EventListener);
    };
  }, []);

  const syncTone = useMemo(() => {
    if (!isOnline) {
      return "warning";
    }

    return lastSyncAt ? "success" : "neutral";
  }, [isOnline, lastSyncAt]);

  const focusText = useMemo(() => {
    if (user?.role === "owner") {
      return "Один экран должен подсказывать одно решение, а не распылять внимание владельца.";
    }

    if (user?.role === "admin") {
      return "Сначала движение смены, потом детализация. Owner-only зоны остаются за владельцем.";
    }

    return "Три шага на смену: взять задачу, подтвердить товар, сразу увидеть остаток и прогресс.";
  }, [currentItem?.caption, user?.role]);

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

      {user?.role !== "worker" ? (
        <section className="shell-utility-grid">
          <article className="utility-card">
            <div className="section-heading">
              <div>
                <div className="panel-kicker">Синхронизация</div>
                <h3>Статус контура</h3>
              </div>
              <span className={`badge ${syncTone === "success" ? "success" : syncTone === "warning" ? "warning" : "neutral"}`}>
                {!isOnline ? "Оффлайн" : lastSyncAt ? "Онлайн" : "Ждем данные"}
              </span>
            </div>

            <div className="utility-stack">
              <div className="utility-inline">
                <span>Последний снимок</span>
                <strong>{formatTime(lastSyncAt)}</strong>
              </div>
              <p className="muted">
                {!isOnline
                  ? "Связь пропала. Не принимайте критичное решение без перепроверки свежего состояния."
                  : "Данные подтягиваются по действиям внутри кабинета и остаются в рабочем ритме."}
              </p>
            </div>
          </article>

          <article className="utility-card">
            <div className="section-heading">
              <div>
                <div className="panel-kicker">Уведомления</div>
                <h3>Что важно не пропустить</h3>
              </div>
              <span className="badge neutral">{notifications.length}</span>
            </div>

            <div className="utility-stack">
              {notifications.length === 0 ? (
                <div className="empty-state">Новых сигналов пока нет. Контур выглядит спокойно.</div>
              ) : (
                notifications.slice(0, 2).map((notification) => (
                  <div key={notification.id} className={`notification-card ${notification.tone}`}>
                    <strong>{notification.title}</strong>
                    <p>{notification.text}</p>
                  </div>
                ))
              )}
            </div>
          </article>

          <article className="utility-card">
            <div className="section-heading">
              <div>
                <div className="panel-kicker">Фокус раздела</div>
                <h3>{currentItem?.label}</h3>
              </div>
            </div>

            <div className="utility-stack">
              <p className="muted">{focusText}</p>
              <div className="utility-inline">
                <span>Информационная зона</span>
                <strong>{currentItem?.caption}</strong>
              </div>
            </div>
          </article>
        </section>
      ) : null}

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
