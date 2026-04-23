import { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { CatalogPage } from "./pages/CatalogPage";
import { StockPage } from "./pages/StockPage";
import { TasksPage } from "./pages/TasksPage";
import { ImportPage } from "./pages/ImportPage";
import { AuditPage } from "./pages/AuditPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { WorkerPage } from "./pages/WorkerPage";
import { SetupPage } from "./pages/SetupPage";
import { useSession, getDefaultRoute } from "./lib/session";
import { Role } from "./lib/api";

function ProtectedRoute({
  children,
  roles,
  withShell = true
}: {
  children: ReactNode;
  roles?: Role[];
  withShell?: boolean;
}) {
  const { user, setup, isBootstrapping } = useSession();

  if (isBootstrapping) {
    return (
      <div className="state-card loading">
        <strong>Поднимаем безопасную сессию...</strong>
        <p>Проверяем refresh-контур и восстанавливаем доступ к рабочим разделам.</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role === "owner" && setup?.needsSetup && withShell) {
    return <Navigate to="/setup" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={getDefaultRoute(user, setup)} replace />;
  }

  return withShell ? <AppShell>{children}</AppShell> : <>{children}</>;
}

function HomeRedirect() {
  const { user, setup, isBootstrapping } = useSession();

  if (isBootstrapping) {
    return (
      <div className="state-card loading">
        <strong>Восстанавливаем доступ к складу...</strong>
        <p>Как только сессия поднимется, продукт сам откроет нужный раздел.</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getDefaultRoute(user, setup)} replace />;
}

export function App() {
  const { user, isBootstrapping } = useSession();

  if (isBootstrapping) {
    return (
      <div className="state-card loading">
        <strong>Восстанавливаем рабочий контур...</strong>
        <p>Подтягиваем безопасную сессию и готовим навигацию без лишних скачков.</p>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <HomeRedirect /> : <LoginPage />} />
      <Route
        path="/setup"
        element={
          <ProtectedRoute roles={["owner"]} withShell={false}>
            <SetupPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute roles={["owner", "admin"]}>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/catalog"
        element={
          <ProtectedRoute roles={["owner", "admin"]}>
            <CatalogPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/stock"
        element={
          <ProtectedRoute roles={["owner", "admin", "worker"]}>
            <StockPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/tasks"
        element={
          <ProtectedRoute roles={["owner", "admin", "worker"]}>
            <TasksPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/import"
        element={
          <ProtectedRoute roles={["owner", "admin"]}>
            <ImportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/analytics"
        element={
          <ProtectedRoute roles={["owner", "admin"]}>
            <AnalyticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/audit"
        element={
          <ProtectedRoute roles={["owner"]}>
            <AuditPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/worker"
        element={
          <ProtectedRoute roles={["owner", "admin", "worker"]}>
            <WorkerPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
