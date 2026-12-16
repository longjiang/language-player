/** A restored pair can be published only on top of this account's cloud baseline. */
export function canMirrorSettingsPair(
  userId: string | undefined,
  restoredUserId: string | null,
  ready: boolean,
): boolean {
  return ready && !!userId && userId === restoredUserId;
}
