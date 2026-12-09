export interface PresenceLike {
  userId: string;
  sessionId: string;
  onlineAt: number;
}

/**
 * Choose the partner from Realtime presence: the newest session of a user
 * who currently holds a seat (never ourselves). A guest whose seat was
 * released may still be present on the channel; they are never chosen.
 */
export function pickSeatedPeer<T extends PresenceLike>(
  presences: T[],
  selfUserId: string,
  holdsSeat: (userId: string) => boolean,
): T | null {
  return (
    presences
      .filter((p) => p.userId !== selfUserId && p.sessionId && holdsSeat(p.userId))
      .sort((a, b) => b.onlineAt - a.onlineAt)[0] ?? null
  );
}
