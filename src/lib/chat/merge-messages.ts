// Pure message-list merge for the chat thread (US-9 AC3).

export type MergeableMessage = { id: string; createdAt: string };

/**
 * Adds `incoming` messages to `current`, skipping ones already shown, and
 * keeps the list in (createdAt, id) order: the same order the server pages by.
 * A message the user just posted can therefore sit between messages that
 * arrive later by poll without being duplicated or misplaced.
 */
export function mergeMessages<T extends MergeableMessage>(current: T[], incoming: T[]): T[] {
  const known = new Set(current.map((message) => message.id));
  const added = incoming.filter((message) => !known.has(message.id));
  if (added.length === 0) {
    return current;
  }
  return [...current, ...added].sort(
    (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
