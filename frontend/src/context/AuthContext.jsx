import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showResetPinModal, setShowResetPinModal] = useState(false);

  const restoreSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const data = await apiRequest('/auth/me');
      setUser(data.member);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = async ({ username, memberId, pin }) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, memberId, pin }),
    });
    setStoredToken(data.token);
    setUser(data.member);
    setShowResetPinModal(String(pin || '').trim() === '1234');
    return data.member;
  };

  const logout = () => {
    const fcmToken = localStorage.getItem('ck_fcm_token');
    if (fcmToken) {
      apiRequest('/sync/push-token', {
        method: 'DELETE',
        body: JSON.stringify({ token: fcmToken }),
      }).catch(() => {});
    }
    setStoredToken(null);
    setUser(null);
    setShowResetPinModal(false);
  };

  const refreshUser = async () => {
    const data = await apiRequest('/auth/me');
    setUser(data.member);
    return data.member;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin: user?.role === 'admin',
        showResetPinModal,
        setShowResetPinModal,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
