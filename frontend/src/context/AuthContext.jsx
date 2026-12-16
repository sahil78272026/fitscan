"use client";

import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { setCacheScope, clearCache } from "@/lib/swrCache";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check for existing token on mount asynchronously
    const timer = setTimeout(() => {
      const savedToken = localStorage.getItem("fitscan_token");
      const savedUser = localStorage.getItem("fitscan_user");
      if (savedToken && savedUser) {
        setToken(savedToken);
        try {
          const parsed = JSON.parse(savedUser);
          setUser(parsed);
          setCacheScope(parsed?.id ?? parsed?.email ?? null);
        } catch {
          // ignore malformed local storage
          setCacheScope(null);
        }
      } else {
        setCacheScope(null);
      }
      setLoading(false);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const login = useCallback((authResponse) => {
    setToken(authResponse.token);
    setUser(authResponse.user);
    setCacheScope(authResponse?.user?.id ?? authResponse?.user?.email ?? null);
    localStorage.setItem("fitscan_token", authResponse.token);
    localStorage.setItem("fitscan_user", JSON.stringify(authResponse.user));
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    clearCache();
    localStorage.removeItem("fitscan_token");
    localStorage.removeItem("fitscan_user");
  }, []);

  const isAuthenticated = !!token;

  return (
    <AuthContext.Provider value={{ user, token, loading, isAuthenticated, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
