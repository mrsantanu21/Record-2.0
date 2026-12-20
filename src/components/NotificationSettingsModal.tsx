import { useEffect } from 'react';
import { useNotifications } from '../context/NotificationContext';
import type { SoundEventType } from '../lib/soundManager';

const EVENT_LABELS: Array<{ key: SoundEventType; label: string; desc: string }> = [
  { key: 'SUCCESS', label: 'Submission & Confirmation', desc: 'Played when actions succeed.' },
  { key: 'NEW_REPORT', label: 'New Incoming Reports', desc: 'Played when new reports arrive in queue.' },
  { key: 'STATUS_UPDATE', label: 'Status Updates', desc: 'Played when report status changes.' },
  { key: 'WARNING', label: 'Warnings & Errors', desc: 'Played on validation or connection alerts.' },
];

export function NotificationSettingsModal({
  coordinatorCode,
}: {
  coordinatorCode?: string;
}) {
  const {
    soundPrefs,
    setSoundEnabled,
    setSoundVolume,
    setEventSoundEnabled,
    testSound,
    settingsOpen,
    setSettingsOpen,
  } = useNotifications();

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="bg-surface border border-border rounded-lg max-w-md w-full p-6 shadow-xl flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[22px]" aria-hidden="true">
              notifications
            </span>
            <h2 id="notification-settings-title" className="font-headline text-title-lg text-primary-text">
              Notification Preferences
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close notification preferences"
            className="p-1.5 rounded-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <label className="flex items-center justify-between gap-3 p-3 rounded-md bg-surface-subtle border border-border cursor-pointer">
          <div>
            <p className="text-label-lg text-primary-text">Enable Sound Alerts</p>
            <p className="text-body-sm text-secondary-text">
              Play subtle audio cues for workflow events
            </p>
          </div>
          <input
            type="checkbox"
            checked={soundPrefs.enabled}
            onChange={(e) => setSoundEnabled(e.target.checked, coordinatorCode)}
            className="w-4 h-4 accent-primary"
          />
        </label>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-label-md text-primary-text">
            <label htmlFor="sound-volume-slider">Volume</label>
            <span className="font-mono text-secondary-text">{soundPrefs.volume}%</span>
          </div>
          <input
            id="sound-volume-slider"
            type="range"
            min={0}
            max={100}
            value={soundPrefs.volume}
            disabled={!soundPrefs.enabled}
            onChange={(e) => setSoundVolume(Number(e.target.value), coordinatorCode)}
            className="w-full accent-primary disabled:opacity-50"
          />
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-label-md text-secondary-text">Event Sounds</p>
          {EVENT_LABELS.map((ev) => (
            <label
              key={ev.key}
              className="flex items-center justify-between gap-3 p-2.5 rounded-md border border-border hover:bg-surface-subtle cursor-pointer"
            >
              <div>
                <p className="text-label-md text-primary-text">{ev.label}</p>
                <p className="text-body-sm text-secondary-text">{ev.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={soundPrefs.events[ev.key]}
                disabled={!soundPrefs.enabled}
                onChange={(e) =>
                  setEventSoundEnabled(ev.key, e.target.checked, coordinatorCode)
                }
                className="w-4 h-4 accent-primary disabled:opacity-50"
              />
            </label>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
          <button
            type="button"
            onClick={() => testSound('SUCCESS')}
            disabled={!soundPrefs.enabled}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-border text-label-md text-primary-text hover:bg-surface-subtle disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              volume_up
            </span>
            <span>Test Sound</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
