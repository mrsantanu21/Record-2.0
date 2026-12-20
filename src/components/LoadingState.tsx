export function LoadingState({
  label = 'Loading...',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-3 text-secondary-text ${
        compact ? 'py-4' : 'py-12'
      }`}
    >
      <span
        className="w-5 h-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin"
        aria-hidden="true"
      />
      <span className="text-body-md font-medium">{label}</span>
    </div>
  );
}
