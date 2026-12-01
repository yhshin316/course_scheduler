export default function StatCard({ label, value, danger = false, onClick }) {
  return (
    <button type="button" className="stat stat-link" onClick={onClick}>
      <span>{label}</span>
      <strong className={danger ? 'danger-text' : ''}>{value}</strong>
    </button>
  )
}
