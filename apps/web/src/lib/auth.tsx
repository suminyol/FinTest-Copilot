import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler, tokenStore } from './api';
import type { AuthResponse, User } from './types';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  | { status: 'authenticated'; user: User };

interface AuthContextValue {
  state: AuthState;
  login(email: string, password: string): Promise<User>;
  register(fullName: string, email: string, password: string): Promise<User>;
  logout(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(() =>
    tokenStore.get() ? { status: 'loading', user: null } : { status: 'anonymous', user: null },
  );

  const logout = useCallback(() => {
    tokenStore.clear();
    queryClient.clear();
    setState({ status: 'anonymous', user: null });
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
  }, [logout]);

  // Validate a stored token on first load.
  useEffect(() => {
    if (!tokenStore.get()) return;
    api<User>('/auth/me')
      .then((user) => setState({ status: 'authenticated', user }))
      .catch(() => logout());
  }, [logout]);

  const accept = useCallback((res: AuthResponse) => {
    tokenStore.set(res.token);
    setState({ status: 'authenticated', user: res.user });
    return res.user;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      login: async (email, password) =>
        accept(
          await api<AuthResponse>('/auth/login', { method: 'POST', body: { email, password } }),
        ),
      register: async (fullName, email, password) =>
        accept(
          await api<AuthResponse>('/auth/register', {
            method: 'POST',
            body: { fullName, email, password },
          }),
        ),
      logout,
    }),
    [state, accept, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const homePathFor = (user: User) =>
  user.role === 'ADMIN' ? '/admin' : user.role === 'APPLICANT' ? '/dashboard' : '/qa';
