import React from 'react';

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-surface border border-border rounded-lg p-8 text-center flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-full bg-surface-subtle text-secondary-text flex items-center justify-center">
        <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="max-w-md flex flex-col gap-1">
        <h2 className="font-headline text-title-lg text-primary-text">{title}</h2>
        <p className="text-body-md text-secondary-text">{description}</p>
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
