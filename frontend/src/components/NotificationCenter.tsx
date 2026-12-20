import { useNotifications } from '../context/NotificationContext';
import type { SoundEventType } from '../lib/soundManager';

const TYPE_STYLES: Record<
  SoundEventType,
  { border: string; iconBg: string; icon: string }
> = {
  SUCCESS: {
    border: 'border-success/40',
    iconBg: 'bg-success-bg text-on-success-bg',
    icon: 'check_circle',
  },
  NEW_REPORT: {
    border: 'border-primary/40',
    iconBg: 'bg-light-blue text-primary',
    icon: 'notifications_active',
  },
  STATUS_UPDATE: {
    border: 'border-primary/30',
    iconBg: 'bg-light-blue text-on-light-blue',
    icon: 'update',
  },
  WARNING: {
    border: 'border-warning/40',
    iconBg: 'bg-warning-bg text-on-warning-bg',
    icon: 'warning',
  },
};

export function NotificationCenter() {
  const { notifications, dismissNotification } = useNotifications();

  if (notifications.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[min(360px,calc(100vw-2rem))]"
    >
      {notifications.map((n) => {
        const style = TYPE_STYLES[n.type] ?? TYPE_STYLES.STATUS_UPDATE;
        return (
          <div
            key={n.id}
            role="status"
            className={`bg-surface border ${style.border} rounded-lg p-3.5 shadow-lg flex items-start gap-3`}
          >
            <div
              className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center ${style.iconBg}`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {style.icon}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-label-lg text-primary-text">{n.title}</p>
              <p className="text-body-sm text-secondary-text break-words">{n.message}</p>
            </div>
            <button
              type="button"
              onClick={() => dismissNotification(n.id)}
              aria-label={`Dismiss ${n.title}`}
              className="text-muted-text hover:text-primary-text p-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
