import { expect, test } from "vitest";
import { isDuplicateItem, mergeGapIntoMemo, MAX_MERGED_MEMO_ITEMS } from "../src/domain/memo-gap-merge";

const item = (text: string, over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(), type: "decision" as const, text, ownerId: null, dueDate: null, dueOriginal: null,
  sources: [{ id: "s1", revision: 1 }], review: "pending" as const, ...over,
});
const memo = (items: ReturnType<typeof item>[]) => ({
  id: "m1", createdAt: "2026-12-03T00:00:00.000Z", sourceRevision: 1, model: "x", items,
}) as never;

test("duplicates ignore case, spacing and punctuation but not item type", () => {
  expect(isDuplicateItem(item("Ship on Friday."), item("ship  on friday"))).toBe(true);
  expect(isDuplicateItem(item("Ship on Friday."), item("Ship on Friday.", { type: "action" }))).toBe(false);
  expect(isDuplicateItem(item("Ship on Friday after QA signs off."), item("Ship on Friday after QA signs off"))).toBe(true);
  expect(isDuplicateItem(item("Ship."), item("Ship on Friday after QA signs off with the vendor."))).toBe(false);
  expect(isDuplicateItem(item("。"), item("！"))).toBe(false);
});

test("merge keeps base items untouched, drops repeats and appends new items with their own citations", () => {
  const base = item("Ship on Friday.", { review: "accepted", sources: [{ id: "s1", revision: 1 }] });
  const repeat = item("ship on friday", { sources: [{ id: "s9", revision: 1 }] });
  const fresh = item("Budget moves to next quarter.", { sources: [{ id: "s9", revision: 1 }] });
  const twice = item("Budget moves to next quarter", { sources: [{ id: "s10", revision: 1 }] });
  const merged = mergeGapIntoMemo(memo([base]), [repeat, fresh, twice])!;
  expect(merged.items).toEqual([base, fresh]);
  expect(merged.added).toBe(1);
  expect(merged.skipped).toBe(2);
  expect(merged.originalItems).toHaveLength(2);
  expect(merged.items[0]).not.toBe(base);
});

test("merge refuses to exceed the memo item limit", () => {
  const items = Array.from({ length: MAX_MERGED_MEMO_ITEMS }, (_, i) => item(`distinct claim number ${i} ${"x".repeat(i % 7)}`, { type: "discussion" }));
  expect(mergeGapIntoMemo(memo(items), [item("one more unique claim")])).toBeUndefined();
});
