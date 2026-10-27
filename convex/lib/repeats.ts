/**
 * Groups repeat submissions (`duplicateOf`, see `reservations.create`) under
 * the booking they repeat, so the admin shows one table per booking. Keeps
 * the order of `rows`; a repeat whose original isn't in `rows` stands alone.
 */
export function groupRepeats<T extends { _id: string; duplicateOf?: string }>(
  rows: readonly T[],
): Array<T & { repeats: T[] }> {
  const ids = new Set(rows.map((row) => row._id));
  const repeatsOf = new Map<string, T[]>();
  for (const row of rows) {
    if (row.duplicateOf && ids.has(row.duplicateOf)) {
      const list = repeatsOf.get(row.duplicateOf) ?? [];
      list.push(row);
      repeatsOf.set(row.duplicateOf, list);
    }
  }
  return rows
    .filter((row) => !(row.duplicateOf && ids.has(row.duplicateOf)))
    .map((row) => ({ ...row, repeats: repeatsOf.get(row._id) ?? [] }));
}

/**
 * The newest submission of a booking. Each submission got its own
 * confirmation, so when a repeat changed the name or party size, its details
 * are the ones the customer was told last.
 */
export function latestSubmission<T extends { _creationTime: number }>(
  booking: T & { repeats: T[] },
): T {
  return booking.repeats.reduce<T>(
    (latest, repeat) => (repeat._creationTime > latest._creationTime ? repeat : latest),
    booking,
  );
}
