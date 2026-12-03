export function CapacityBar({ used, total, label }: { used: number; total: number; label: string }) {
  const value = total ? Math.min(100, 100 * used / total) : 0
  return (
    <div className="capacity-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="capacity-fill" style={{ width: `${value}%` }} />
    </div>
  )
}
