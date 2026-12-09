import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { AuthContext, type AuthContextType } from './auth-context';

export const AuthProvider = ({ 
  children, 
  value 
}: { 
  children: ReactNode; 
  value: AuthContextType 
}) => {
  const { user, userRole, isGuest, setShowLoginModal, openRegistration, continueAsGuest } = value;
  const stableValue = useMemo(
    () => ({ user, userRole, isGuest, setShowLoginModal, openRegistration, continueAsGuest }),
    [user, userRole, isGuest, setShowLoginModal, openRegistration, continueAsGuest]
  );

  return (
    <AuthContext.Provider value={stableValue}>
      {children}
    </AuthContext.Provider>
  );
};