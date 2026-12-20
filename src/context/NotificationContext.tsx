import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getSoundPreferencesApi, updateSoundPreferencesApi } from '../lib/api';
import {
  soundManager,
  type SoundEventType,
  type SoundPreferences,
} from '../lib/soundManager';

export interface AppNotification {
  id: string;
  type: SoundEventType;
  title: string;
  message: string;
  createdAt: number;
}

export interface NotifyPayload {
  type: SoundEventType;
  title: string;
  message: string;
  dedupKey?: string;
  silent?: boolean;
}

interface NotificationContextValue {
  notifications: AppNotification[];
  notify: (payload: NotifyPayload) => void;
  dismissNotification: (id: string) => void;
  soundPrefs: SoundPreferences;
  setSoundEnabled: (enabled: boolean, coordinatorCode?: string) => void;
  setSoundVolume: (volume: number, coordinatorCode?: string) => void;
  setEventSoundEnabled: (
    event: SoundEventType,
    enabled: boolean,
    coordinatorCode?: string,
  ) => void;
  testSound: (event?: SoundEventType) => boolean;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [soundPrefs, setSoundPrefs] = useState<SoundPreferences>(() =>
    soundManager.getPreferences(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const recentKeysRef = useRef(new Map<string, number>());
  const timersRef = useRef(new Map<string, number>());
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = soundManager.subscribe((next) => setSoundPrefs(next));
    const handleUnlock = () => {
      soundManager.unlock();
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true, once: true });
    window.addEventListener('keydown', handleUnlock, { passive: true, once: true });

    getSoundPreferencesApi()
      .then((serverPrefs) => {
        if (active) {
          soundManager.setPreferences(serverPrefs);
        }
      })
      .catch(() => {
        // Keep local/default preferences if server is unreachable
      });

    const timers = timersRef.current;
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const dismissNotification = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const notify = useCallback(
    (payload: NotifyPayload) => {
      const now = Date.now();
      if (payload.dedupKey) {
        const last = recentKeysRef.current.get(payload.dedupKey);
        if (last !== undefined && now - last < 4000) {
          return;
        }
        recentKeysRef.current.set(payload.dedupKey, now);
      }

      if (!payload.silent) {
        soundManager.play(payload.type, payload.dedupKey);
      }

      const id = `notif-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const item: AppNotification = {
        id,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        createdAt: now,
      };

      setNotifications((prev) => [item, ...prev].slice(0, 4));

      const timerId = window.setTimeout(() => {
        timersRef.current.delete(id);
        setNotifications((prev) => prev.filter((n) => n.id !== id));
      }, 4500);
      timersRef.current.set(id, timerId);
    },
    [],
  );

  const persistPrefs = useCallback(
    (next: SoundPreferences, coordinatorCode?: string) => {
      soundManager.setPreferences(next);
      if (!coordinatorCode) return;

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void updateSoundPreferencesApi(next, coordinatorCode).catch(() => {
          // Local prefs remain applied if save fails
        });
      }, 250);
    },
    [],
  );

  const setSoundEnabled = useCallback(
    (enabled: boolean, coordinatorCode?: string) => {
      persistPrefs({ ...soundManager.getPreferences(), enabled }, coordinatorCode);
    },
    [persistPrefs],
  );

  const setSoundVolume = useCallback(
    (volume: number, coordinatorCode?: string) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volume)));
      persistPrefs({ ...soundManager.getPreferences(), volume: clamped }, coordinatorCode);
    },
    [persistPrefs],
  );

  const setEventSoundEnabled = useCallback(
    (event: SoundEventType, enabled: boolean, coordinatorCode?: string) => {
      const current = soundManager.getPreferences();
      persistPrefs(
        {
          ...current,
          events: { ...current.events, [event]: enabled },
        },
        coordinatorCode,
      );
    },
    [persistPrefs],
  );

  const testSound = useCallback((event: SoundEventType = 'SUCCESS') => {
    return soundManager.play(event);
  }, []);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        notify,
        dismissNotification,
        soundPrefs,
        setSoundEnabled,
        setSoundVolume,
        setEventSoundEnabled,
        testSound,
        settingsOpen,
        setSettingsOpen,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}
