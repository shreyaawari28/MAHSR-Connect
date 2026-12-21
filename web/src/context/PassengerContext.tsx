import { REALTIME_EVENT_CHANNEL } from '@pravaha/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { ENV } from '../config/env';
import { passengerApi, PassengerStation, PassengerUser } from '../services/passengerApi';

const PASSENGER_TOKEN_KEY = 'mahsr_passenger_token';

interface PassengerToast {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'info' | 'warning' | 'error';
}

interface PassengerContextValue {
  isHydrating: boolean;
  token: string | null;
  user: PassengerUser | null;
  stations: PassengerStation[];
  isWsConnected: boolean;
  toasts: PassengerToast[];
  pushToast: (t: Omit<PassengerToast, 'id'>) => void;
  dismissToast: (id: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  register: (params: { email: string; password: string; fullName: string; phone?: string }) => Promise<void>;
  signInGuest: (fullName?: string) => Promise<void>;
  signOut: () => void;
  refreshUser: () => Promise<void>;
}

const PassengerContext = createContext<PassengerContextValue | undefined>(undefined);

export const PassengerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [isHydrating, setIsHydrating] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PassengerUser | null>(null);
  const [isWsConnected, setIsWsConnected] = useState(false);
  const [toasts, setToasts] = useState<PassengerToast[]>([]);

  const pushToast = useCallback((t: Omit<PassengerToast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const signOut = useCallback(() => {
    passengerApi.setToken(null);
    localStorage.removeItem(PASSENGER_TOKEN_KEY);
    setToken(null);
    setUser(null);
    queryClient.removeQueries({ queryKey: ['passenger'] });
  }, [queryClient]);

  useEffect(() => {
    passengerApi.setUnauthorizedHandler(() => {
      signOut();
    });
    return () => passengerApi.setUnauthorizedHandler(null);
  }, [signOut]);

  const stationsQuery = useQuery({
    queryKey: ['passenger', 'stations'],
    queryFn: async () => {
      const res = await passengerApi.getStations();
      return Array.isArray(res.stations) ? res.stations : [];
    },
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      const stored = localStorage.getItem(PASSENGER_TOKEN_KEY);
      if (!stored) {
        if (active) setIsHydrating(false);
        return;
      }
      passengerApi.setToken(stored);
      try {
        const res = await passengerApi.getMe();
        if (active) {
          setToken(stored);
          setUser(res.user);
        }
      } catch {
        passengerApi.setToken(null);
        localStorage.removeItem(PASSENGER_TOKEN_KEY);
      } finally {
        if (active) setIsHydrating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!token || !user) {
      setIsWsConnected(false);
      return;
    }

    const socket: Socket = io(ENV.wsUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => setIsWsConnected(true));
    socket.on('disconnect', () => setIsWsConnected(false));
    socket.on(REALTIME_EVENT_CHANNEL, (evt: { eventType?: string; payload?: Record<string, unknown> }) => {
      if (!evt?.eventType) return;
      if (evt.eventType === 'PASSENGER_BOARDED') {
        pushToast({
          title: 'Boarding Verified',
          description: 'Your QR ticket was scanned at the gate. Have a great journey!',
          variant: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['passenger', 'bookings'] });
      } else if (
        evt.eventType === 'BOOKING_CREATED' ||
        evt.eventType === 'BOOKING_CANCELLED' ||
        evt.eventType === 'PLATFORM_ASSIGNED'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['passenger', 'bookings'] });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [token, user, pushToast, queryClient]);

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await passengerApi.login(email, password);
    localStorage.setItem(PASSENGER_TOKEN_KEY, res.token);
    passengerApi.setToken(res.token);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const register = useCallback(
    async (params: { email: string; password: string; fullName: string; phone?: string }) => {
      const res = await passengerApi.register(params);
      localStorage.setItem(PASSENGER_TOKEN_KEY, res.token);
      passengerApi.setToken(res.token);
      setToken(res.token);
      setUser(res.user);
    },
    []
  );

  const signInGuest = useCallback(async (fullName?: string) => {
    const res = await passengerApi.guestLogin(fullName);
    localStorage.setItem(PASSENGER_TOKEN_KEY, res.token);
    passengerApi.setToken(res.token);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const refreshUser = useCallback(async () => {
    const res = await passengerApi.getMe();
    setUser(res.user);
  }, []);

  const value = useMemo<PassengerContextValue>(
    () => ({
      isHydrating,
      token,
      user,
      stations: stationsQuery.data ?? [],
      isWsConnected,
      toasts,
      pushToast,
      dismissToast,
      signIn,
      register,
      signInGuest,
      signOut,
      refreshUser,
    }),
    [
      isHydrating,
      token,
      user,
      stationsQuery.data,
      isWsConnected,
      toasts,
      pushToast,
      dismissToast,
      signIn,
      register,
      signInGuest,
      signOut,
      refreshUser,
    ]
  );

  return <PassengerContext.Provider value={value}>{children}</PassengerContext.Provider>;
};

export function usePassenger(): PassengerContextValue {
  const ctx = useContext(PassengerContext);
  if (!ctx) throw new Error('usePassenger must be used within PassengerProvider');
  return ctx;
}
