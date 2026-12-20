import type { IncidentStatus, UrgencyLevel } from '../../../shared/schemas';

const STATUS_STYLES: Record<IncidentStatus, { bg: string; icon: string }> = {
  Submitted: {
    bg: 'bg-light-blue text-on-light-blue border-primary/20',
    icon: 'mark_email_read',
  },
  'Under Review': {
    bg: 'bg-warning-bg text-on-warning-bg border-warning/30',
    icon: 'visibility',
  },
  'In Progress': {
    bg: 'bg-light-blue text-primary border-primary/30',
    icon: 'engineering',
  },
  Resolved: {
    bg: 'bg-success-bg text-on-success-bg border-success/30',
    icon: 'check_circle',
  },
  Closed: {
    bg: 'bg-surface-subtle text-secondary-text border-border',
    icon: 'archive',
  },
};

const URGENCY_STYLES: Record<UrgencyLevel, string> = {
  Low: 'bg-surface-subtle text-secondary-text border-border',
  Medium: 'bg-light-blue text-on-light-blue border-primary/20',
  High: 'bg-warning-bg text-on-warning-bg border-warning/30',
  Critical: 'bg-danger-bg text-on-danger-bg border-danger/30',
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.Submitted;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-label-md whitespace-nowrap ${style.bg}`}
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
        {style.icon}
      </span>
      <span>{status}</span>
    </span>
  );
}

export function UrgencyBadge({ urgency }: { urgency: UrgencyLevel }) {
  const cls = URGENCY_STYLES[urgency] ?? URGENCY_STYLES.Medium;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-label-sm whitespace-nowrap ${cls}`}
    >
      {urgency}
    </span>
  );
}
