import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);

/** The signed-in user and the calls that change who that is. */
export const useAuth = () => useContext(AuthContext);
