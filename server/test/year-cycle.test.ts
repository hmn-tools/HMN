import { expect, test } from "bun:test";
import { yearNoteDraft } from "../src/workers/goals";
import type { Visible } from "../src/workers/context";

function note(year: number): Visible {
  return {
    id: `note_${year}`,
    type: "note",
    title: `The year ${year}`,
    status: "open",
    kind: "review",
    area_id: null,
    tier: "private",
    due_at: null,
    body: null,
    properties: { year_review: year },
  };
}

test("December proposes the year note when it is missing", () => {
  const draft = yearNoteDraft([], new Date("2026-12-09T08:00:00.000Z"), "Asia/Hong_Kong");
  expect(draft?.title).toBe("Write the 2026 year note");
  expect(yearNoteDraft([note(2026)], new Date("2026-12-09T08:00:00.000Z"), "Asia/Hong_Kong")).toBeNull();
  expect(yearNoteDraft([], new Date("2026-11-09T08:00:00.000Z"), "Asia/Hong_Kong")).toBeNull();
});
