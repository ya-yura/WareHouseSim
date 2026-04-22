import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { LoginResponse, SessionUser, setApiToken } from "./api";

const STORAGE_KEY = "sklad-start-session";

interface SessionContextValue {
  token: string | null;
  user: SessionUser | null;
  login: (response: LoginResponse) => void;
  logout: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { token: null, user: null };
    }

    return JSON.parse(raw) as { token: string; user: SessionUser };
  } catch {
    return { token: null, user: null };
  }
}

const initialSession = loadSession();
setApiToken(initialSession.token);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(initialSession.token);
  const [user, setUser] = useState<SessionUser | null>(initialSession.user);

  useEffect(() => {
    if (token && user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [token, user]);

  return (
    <SessionContext.Provider
      value={{
        token,
        user,
        login: (response) => {
          setApiToken(response.token);
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: response.token, user: response.user }));
          setToken(response.token);
          setUser(response.user);
        },
        logout: () => {
          setApiToken(null);
          localStorage.removeItem(STORAGE_KEY);
          setToken(null);
          setUser(null);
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
