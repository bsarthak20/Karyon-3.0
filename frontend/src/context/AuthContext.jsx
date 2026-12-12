import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    let active = true;
    api.get('/auth/me')
      .then(async () => {
        const workspace = await api.get('/workspace');
        if (active) {
          setUser(workspace.user);
          window.dispatchEvent(new CustomEvent('karyon:workspace-restored', { detail: workspace }));
        }
      })
      .catch(error => {
        if (active && error.status !== 401) console.error(error);
      })
      .finally(() => active && setRestoring(false));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener('karyon:session-expired', onExpired);
    return () => window.removeEventListener('karyon:session-expired', onExpired);
  }, []);

  const login = async ({ email, password }) => {
    await api.post('/auth/login', { email: email.trim(), password });
    const workspace = await api.get('/workspace');
    setUser(workspace.user);
    window.dispatchEvent(new CustomEvent('karyon:workspace-restored', { detail: workspace }));
  };

  const signup = async ({ name, email, password, org, role }) => {
    await api.post('/auth/register', {
      name: name.trim(),
      email: email.trim(),
      password,
      organization: org.trim(),
      jobTitle: role
    });
    const workspace = await api.get('/workspace');
    setUser(workspace.user);
    window.dispatchEvent(new CustomEvent('karyon:workspace-restored', { detail: workspace }));
  };

  const logout = async () => {
    await api.post('/auth/logout');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, restoring, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
