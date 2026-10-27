/**
 * The first `limit` of `rows`, which come by date, without the date the limit
 * cuts through: each day in the result is complete, so its totals are right.
 * `missingFrom` is the first date left out, or null when nothing is.
 */
export function takeWholeDays<T extends { date: string }>(
  rows: readonly T[],
  limit: number,
): { rows: T[]; missingFrom: string | null } {
  if (rows.length <= limit) return { rows: [...rows], missingFrom: null };
  const missingFrom = rows[limit].date;
  return { rows: rows.slice(0, limit).filter((row) => row.date < missingFrom), missingFrom };
}
