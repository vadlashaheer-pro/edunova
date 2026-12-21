/**
 * Pure, dependency-free conflict-safe entity merge helpers shared by cloud sync and unit tests.
 */

export interface TimestampedEntity {
  id: string;
  updatedAt?: string;
  completedAt?: string;
  detectedAt?: string;
  uploadedAt?: string;
  endedAt?: string;
  createdAt?: string;
  timestamp?: string;
}

export function extractEntityTimestamp(item: TimestampedEntity): string {
  return (
    item.updatedAt ||
    item.completedAt ||
    item.endedAt ||
    item.uploadedAt ||
    item.detectedAt ||
    item.timestamp ||
    item.createdAt ||
    ''
  );
}

/**
 * Deterministic timestamp-aware merge across two device/cloud snapshots.
 * Preserves records unique to either side and keeps the newer version when both share an ID.
 */
export function mergeEntityListsById<T extends TimestampedEntity>(
  cloudItems: T[],
  serverItems: T[]
): { merged: T[]; serverOnlyCount: number } {
  const map = new Map<string, T>();
  for (const item of cloudItems) {
    map.set(item.id, item);
  }
  let serverOnlyCount = 0;
  for (const item of serverItems) {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      serverOnlyCount += 1;
    } else {
      const incomingTs = extractEntityTimestamp(item);
      const existingTs = extractEntityTimestamp(existing);
      if (incomingTs && existingTs && incomingTs > existingTs) {
        map.set(item.id, item);
        serverOnlyCount += 1;
      }
    }
  }
  return { merged: Array.from(map.values()), serverOnlyCount };
}
