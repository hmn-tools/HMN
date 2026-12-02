import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createApp, type App } from "../src/app";
import { reminderDrafts, shouldMirrorList, type ReminderList } from "../src/plugins/reminders";
import { call } from "./helpers";

const options = { sourceId: "source_reminders", tier: "household" as const };

function grocery(shared = true, items?: ReminderList["items"]): ReminderList {
  return {
    id: "list-groceries",
    title: "Groceries",
    shared,
    sharees: shared ? 2 : 0,
    items: items ?? [
      { id: "item-milk", title: "Milk", completed: false },
      { id: "item-eggs", title: "Eggs", completed: false },
    ],
  };
}

function packing(): ReminderList {
  return {
    id: "list-packing",
    title: "Packing",
    shared: true,
    sharees: 2,
    items: [{ id: "item-passport", title: "Passport", completed: false }],
  };
}

function personal(): ReminderList {
  return {
    id: "list-personal",
    title: "Personal errands",
    shared: false,
    sharees: 0,
    items: [{ id: "item-secret", title: "A private errand", completed: false }],
  };
}

function owner(app: App) {
  return { key: app.secrets!.owner, surface: "phone" };
}

function listApp() {
  const dataDir = mkdtempSync(join(tmpdir(), "hmn-reminders-"));
  const app = createApp({
    dataDir,
    kek: randomBytes(32),
    now: () => new Date("2026-11-12T10:00:00.000Z"),
    timeZone: "Australia/Perth",
    seed: "empty",
  });
  app.hmn.remindersWriteBack = false;
  return app;
}

test("only a shared list is mirrored unless the owner names the id", () => {
  expect(shouldMirrorList(grocery(true), null)).toBe(true);
  expect(shouldMirrorList(personal(), null)).toBe(false);
  expect(shouldMirrorList(personal(), [])).toBe(false);
  expect(shouldMirrorList(personal(), ["list-personal"])).toBe(true);
  expect(shouldMirrorList(grocery(true), ["list-packing"])).toBe(false);
});

test("a shared list becomes a Household list and its items, and a personal list is left out", () => {
  const drafts = reminderDrafts([grocery(), personal()], [], options);
  expect(drafts.map((draft) => draft.external_id)).toEqual(["list-groceries", "item-milk", "item-eggs"]);
  const list = drafts.find((draft) => draft.external_id === "list-groceries")!;
  expect(list.op).toBe("create");
  expect(list.entity.tier).toBe("household");
  expect(list.entity.kind).toBe("list");
  expect((list.entity.properties as { mirror: boolean }).mirror).toBe(true);
  const milk = drafts.find((draft) => draft.external_id === "item-milk")!;
  expect(milk.links).toEqual([{ rel: "part_of", to_type: "project", to_external_id: "list-groceries" }]);
});

test("a later read updates a title, ticks a done item, and marks a missing item done", () => {
  const existing = [
    { id: "project_1", type: "project", kind: "list", title: "Groceries", status: "active", external_id: "list-groceries", source_id: options.sourceId },
    { id: "task_1", type: "task", kind: "item", title: "Milk", status: "open", external_id: "item-milk", source_id: options.sourceId, parent_external_id: "list-groceries" },
    { id: "task_2", type: "task", kind: "item", title: "Eggs", status: "open", external_id: "item-eggs", source_id: options.sourceId, parent_external_id: "list-groceries" },
  ];
  const next = grocery(true, [
    { id: "item-milk", title: "Milk 2L", completed: true },
  ]);
  next.title = "Weekly groceries";
  const drafts = reminderDrafts([next], existing, options);
  expect(drafts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ op: "update", external_id: "list-groceries", patch: { title: "Weekly groceries" } }),
      expect.objectContaining({ op: "update", external_id: "item-milk", patch: { title: "Milk 2L", status: "done", due_at: null } }),
      expect.objectContaining({ op: "update", external_id: "item-eggs", patch: { status: "done" } }),
    ]),
  );
  expect(reminderDrafts([next], existing, options).length).toBe(3);
  // A second identical pass makes no further drafts after those updates would have been applied.
  const applied = existing.map((row) => {
    const draft = drafts.find((item) => item.external_id === row.external_id);
    if (!draft?.patch) return row;
    return { ...row, title: (draft.patch.title as string) ?? row.title, status: (draft.patch.status as string) ?? row.status };
  });
  expect(reminderDrafts([next], applied, options)).toEqual([]);
});

test("an empty title is skipped, and a named personal list can be opted in", () => {
  const blank = grocery(true, [{ id: "item-blank", title: "   ", completed: false }, { id: "item-bread", title: "Bread", completed: false }]);
  expect(reminderDrafts([blank], [], options).map((draft) => draft.external_id)).toEqual(["list-groceries", "item-bread"]);
  const opted = reminderDrafts([blank, personal()], [], { ...options, selected: ["list-personal"] });
  expect(opted.map((draft) => draft.external_id)).toEqual(["list-personal", "item-secret"]);
});

test("the snapshot writes Household lists the fridge can show, and leaves a personal list off the graph", async () => {
  const app = listApp();
  try {
    const changes = app.hmn.applyReminderSnapshot([grocery(), packing(), personal()]);
    expect(changes).toBe(5);
    expect(app.hmn.applyReminderSnapshot([grocery(), packing(), personal()])).toBe(0);

    const lists = await call(app, "/api/v1/lists", { ...owner(app) });
    expect(lists.status).toBe(200);
    const rows = (lists.json as { lists: Array<{ list: { id: string; title: string; tier: string }; items: Array<{ title: string; status: string }> }> }).lists;
    expect(rows.map((row) => row.list.title).sort()).toEqual(["Groceries", "Packing"]);
    expect(rows.every((row) => row.list.tier === "household")).toBe(true);
    const groceries = rows.find((row) => row.list.title === "Groceries")!;
    expect(groceries.items.map((item) => item.title)).toEqual(["Milk", "Eggs"]);
    expect(JSON.stringify(lists.json)).not.toContain("Personal errands");
    expect(JSON.stringify(lists.json)).not.toContain("A private errand");

    // Items stay off Today, as any other list item does.
    const today = await call(app, "/api/v1/screens/today", { ...owner(app) });
    expect(JSON.stringify(today.json)).not.toContain("Milk");
  } finally {
    app.close();
  }
});

test("a tick on a mirrored item is allowed, and add, rename, or delete is refused", async () => {
  const app = listApp();
  try {
    app.hmn.applyReminderSnapshot([grocery()]);
    const lists = await call(app, "/api/v1/lists", { ...owner(app) });
    const groceries = (lists.json as { lists: Array<{ list: { id: string; title: string }; items: Array<{ id: string; title: string }> }> }).lists[0]!;
    const milk = groceries.items.find((item) => item.title === "Milk")!;

    const tick = await call(app, `/api/v1/task/${milk.id}`, { method: "PATCH", ...owner(app), body: { status: "done" } });
    expect(tick.status).toBe(200);
    expect((tick.json as { status: string }).status).toBe("done");

    const again = await call(app, `/api/v1/task/${milk.id}`, { method: "PATCH", ...owner(app), body: { status: "open" } });
    expect(again.status).toBe(200);

    const rename = await call(app, `/api/v1/task/${milk.id}`, { method: "PATCH", ...owner(app), body: { title: "Oat milk" } });
    expect(rename.status).toBe(409);

    const add = await call(app, "/api/v1/items", { method: "POST", ...owner(app), body: { parent_id: groceries.list.id, title: "Butter" } });
    expect(add.status).toBe(409);

    const remove = await call(app, `/api/v1/task/${milk.id}`, { method: "DELETE", ...owner(app) });
    expect(remove.status).toBe(409);

    const listRemove = await call(app, `/api/v1/project/${groceries.list.id}`, { method: "DELETE", ...owner(app) });
    expect(listRemove.status).toBe(409);

    const listRename = await call(app, `/api/v1/project/${groceries.list.id}`, { method: "PATCH", ...owner(app), body: { title: "Shopping" } });
    expect(listRename.status).toBe(409);
  } finally {
    app.close();
  }
});

test("a shared list that leaves Reminders is not emptied, and a missing item is marked done", async () => {
  const app = listApp();
  try {
    app.hmn.applyReminderSnapshot([grocery(), packing()]);
    expect(app.hmn.applyReminderSnapshot([grocery(true, [{ id: "item-milk", title: "Milk", completed: false }])])).toBe(1);
    const lists = await call(app, "/api/v1/lists", { ...owner(app) });
    const rows = (lists.json as { lists: Array<{ list: { title: string }; items: Array<{ title: string; status: string }> }> }).lists;
    const groceries = rows.find((row) => row.list.title === "Groceries")!;
    const eggs = groceries.items.find((item) => item.title === "Eggs");
    expect(eggs?.status).toBe("done");
    expect(rows.find((row) => row.list.title === "Packing")).toBeDefined();
  } finally {
    app.close();
  }
});
