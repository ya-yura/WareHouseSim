import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { api, ApiError, AuthResponse, SessionUser, setApiToken, SetupState } from "./api";

interface SessionContextValue {
  token: string | null;
  user: SessionUser | null;
  setup: SetupState | null;
  isBootstrapping: boolean;
  login: (response: AuthResponse) => void;
  replaceSetup: (setup: SetupState) => void;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function clearSession(setToken: (value: string | null) => void, setUser: (value: SessionUser | null) => void, setSetup: (value: SetupState | null) => void) {
  setApiToken(null);
  setToken(null);
  setUser(null);
  setSetup(null);
}

export function getDefaultRoute(user: SessionUser, setup: SetupState | null) {
  if (user.role === "worker") {
    return "/worker";
  }

  if (user.role === "owner" && setup?.needsSetup) {
    return "/setup";
  }

  return "/";
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const response = await api.refresh();
        setApiToken(response.token);
        setToken(response.token);
        setUser(response.user);
        setSetup(response.setup);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) {
          console.error(error);
        }
        clearSession(setToken, setUser, setSetup);
      } finally {
        setIsBootstrapping(false);
      }
    })();
  }, []);

  return (
    <SessionContext.Provider
      value={{
        token,
        user,
        setup,
        isBootstrapping,
        login: (response) => {
          setApiToken(response.token);
          setToken(response.token);
          setUser(response.user);
          setSetup(response.setup);
        },
        replaceSetup: (nextSetup) => {
          setSetup(nextSetup);
        },
        logout: async () => {
          try {
            await api.logout();
          } catch (error) {
            console.error(error);
          } finally {
            clearSession(setToken, setUser, setSetup);
          }
        }
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);

  if (!context) {
    throw new Error("useSession must be used within SessionProvider");
  }

  return context;
}
