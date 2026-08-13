import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "../types";

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  setSession: (user: User, accessToken: string, refreshToken: string) => void;
  setAccessToken: (accessToken: string, refreshToken: string) => void;
  clear: () => void;
}

/**
 * Persisted to localStorage so a page reload doesn't force a re-login.
 * The tradeoff documented in the README: an httpOnly cookie would be
 * more resistant to XSS-based token theft than localStorage, at the
 * cost of needing CSRF protection instead. Scoped out here in favor of
 * getting real refresh-token rotation right (see backend/src/auth.ts).
 */
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      setSession: (user, accessToken, refreshToken) => set({ user, accessToken, refreshToken }),
      setAccessToken: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      clear: () => set({ user: null, accessToken: null, refreshToken: null }),
    }),
    { name: "kanban-auth" }
  )
);
