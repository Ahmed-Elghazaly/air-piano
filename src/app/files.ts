/** "thin-air-2026-12-20-1405.mid" */
export function takeFileName(date: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `thin-air-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.${ext}`;
}

/** "0:07" */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
