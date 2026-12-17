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
import { endsSession } from './session';
import type { AuthResponse, User } from './types';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  /** A token is stored but could not be checked (server unreachable or failing). */
  | { status: 'unavailable'; user: null }
  | { status: 'authenticated'; user: User };

interface AuthContextValue {
  state: AuthState;
  login(email: string, password: string): Promise<User>;
  register(fullName: string, email: string, password: string): Promise<User>;
  logout(): void;
  /** Checks the stored token again after the session check could not complete. */
  retry(): void;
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

  // Validate a stored token. Only a 401 ends the session (the API client then
  // calls logout); any other failure keeps the token and lets the user retry.
  const validate = useCallback(() => {
    if (!tokenStore.get()) return;
    setState({ status: 'loading', user: null });
    api<User>('/auth/me')
      .then((user) => setState({ status: 'authenticated', user }))
      .catch((err: unknown) => {
        if (endsSession(err)) logout();
        else if (tokenStore.get()) setState({ status: 'unavailable', user: null });
      });
  }, [logout]);

  useEffect(validate, [validate]);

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
      retry: validate,
    }),
    [state, accept, logout, validate],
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
