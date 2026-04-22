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
import { WorkerPage } from "./pages/WorkerPage";
import { useSession } from "./lib/session";

function ProtectedRoute({
  children,
  roles
}: {
  children: ReactNode;
  roles?: Array<"owner" | "worker">;
}) {
  const { user } = useSession();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === "worker" ? "/worker" : "/"} replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function HomeRedirect() {
  const { user } = useSession();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={user.role === "owner" ? "/" : "/worker"} replace />;
}

export function App() {
  const { user } = useSession();

  return (
    <Routes>
      <Route path="/login" element={user ? <HomeRedirect /> : <LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute roles={["owner"]}>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/catalog"
        element={
          <ProtectedRoute roles={["owner"]}>
            <CatalogPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/stock"
        element={
          <ProtectedRoute roles={["owner", "worker"]}>
            <StockPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/tasks"
        element={
          <ProtectedRoute roles={["owner", "worker"]}>
            <TasksPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/import"
        element={
          <ProtectedRoute roles={["owner"]}>
            <ImportPage />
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
          <ProtectedRoute roles={["owner", "worker"]}>
            <WorkerPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
