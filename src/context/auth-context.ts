import { createContext } from 'react';
import type { User } from '../types';

export interface AuthContextType {
  user: User | null;
  userRole: string;
  isGuest: boolean;
  setShowLoginModal: (show: boolean) => void;
  openRegistration: () => void;
  continueAsGuest: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
