export function savedIdOf(saved: { id?: unknown }): string {
  if (typeof saved.id !== 'string' || saved.id.length === 0)
    throw new Error('TOKEN_ID_MISSING: a saved token has no id');
  return saved.id;
}

export function savedLock(
  key: string,
  built: { chestType?: unknown; isLocked?: boolean },
  saved: { isLocked?: boolean },
): boolean | undefined {
  return built.chestType || key === 'delve-descent'
    ? (saved.isLocked ?? built.isLocked)
    : built.isLocked;
}
