import type { Meeting, MemoItem } from "./model";

type MemoVersion = Meeting["memos"][number];

export const MAX_MERGED_MEMO_ITEMS = 500;

const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

const sourceKey = (item: MemoItem) => item.sources.map(source => `${source.id}:${source.revision}`).sort().join("|");

/** Same claim: same type and identical text once case, spacing and punctuation are ignored, or one text contains the other at similar length. */
export function isDuplicateItem(base: MemoItem, gap: MemoItem): boolean {
  if (base.type !== gap.type) return false;
  const left = normalize(base.text), right = normalize(gap.text);
  if (!left || !right) return false;
  if (left === right) return true;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.length / long.length >= 0.8 && long.includes(short);
}

/**
 * Add the notes from a gap-fill review to an earlier memo version. Base items are kept exactly as they
 * are, including their ids, edits, review state and citations. A gap item that repeats a base item is
 * dropped; everything else is appended as a new pending item with its own citations.
 * Returns undefined when the combined memo would exceed the item limit.
 */
export function mergeGapIntoMemo(base: MemoVersion, gapItems: readonly MemoItem[]):
  { items: MemoItem[]; originalItems: MemoItem[]; added: number; skipped: number } | undefined {
  const added: MemoItem[] = [];
  let skipped = 0;
  for (const gap of gapItems) {
    const repeated = base.items.some(item => isDuplicateItem(item, gap)) ||
      added.some(item => isDuplicateItem(item, gap) || (item.type === gap.type && sourceKey(item) === sourceKey(gap) && normalize(item.text) === normalize(gap.text)));
    if (repeated) skipped++;
    else added.push(gap);
  }
  if (base.items.length + added.length > MAX_MERGED_MEMO_ITEMS) return undefined;
  return {
    items: [...structuredClone(base.items), ...added],
    originalItems: [...structuredClone(base.originalItems ?? base.items), ...structuredClone(added)],
    added: added.length,
    skipped,
  };
}
