import { useCallback, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../contexts/authContextValue';

/**
 * SMA-448, lot F3, step L4 — HOW to sign in again, once a request answered 401:
 * `logout`, then the login page. Server-side, ending the session is an attempt,
 * not a guarantee: `logout` asks for the cookie to be cleared, and a failure is
 * logged, not thrown. Client-side, it clears the user in every case, so the
 * guest route lets the login page through. Read through the context itself
 * rather than `useAuth`, which throws without a provider: a surface mounted
 * without one — a test, a page harness — still navigates.
 */
export function useReconnect(): () => Promise<void> {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  return useCallback(async () => {
    await auth?.logout();
    navigate('/login');
  }, [auth, navigate]);
}
