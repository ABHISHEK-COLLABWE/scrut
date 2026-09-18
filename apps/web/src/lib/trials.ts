export const FREE_SCAN_LIMIT = Number(process.env.FREE_SCAN_LIMIT ?? 3);

export function trialsLeftInfo(completedScans: number): {
  left: number;
  limit: number;
  exhausted: boolean;
} {
  const left = Math.max(0, FREE_SCAN_LIMIT - completedScans);
  return { left, limit: FREE_SCAN_LIMIT, exhausted: left <= 0 };
}
