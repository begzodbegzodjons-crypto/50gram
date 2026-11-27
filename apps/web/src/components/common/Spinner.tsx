interface SpinnerProps {
  large?: boolean;
  label?: string;
}

export function Spinner({ large, label = 'Yuklanmoqda' }: SpinnerProps) {
  return (
    <div className="col center" style={{ gap: 12, padding: 32 }} role="status" aria-label={label}>
      <div className={`spinner ${large ? 'lg' : ''}`} />
      <span className="muted small">{label}</span>
    </div>
  );
}
