/**
 * Compare Apple Reminders with the HMN mirror. A new shared list is a create, a changed title or item is
 * an update, and an item that left the list is marked done. The plugin never deletes. Reminders is the
 * source of truth for this first pass.
 */

export type ReminderItem = {
  id: string;
  title: string;
  completed: boolean;
  due?: string | null;
  updated_at?: string | null;
};

export type ReminderList = {
  id: string;
  title: string;
  source?: string;
  source_type?: string;
  shared: boolean;
  sharees?: number;
  modifiable?: boolean;
  open?: number;
  done?: number;
  items: ReminderItem[];
};

export type MirroredRow = {
  id: string;
  type: string;
  kind: string | null;
  title: string;
  status: string | null;
  external_id: string | null;
  source_id: string | null;
  due_at?: string | null;
  parent_external_id?: string | null;
};

export type ReminderDraft = {
  op: "create" | "update";
  reason: string;
  external_id: string;
  id?: string;
  entity: Record<string, unknown>;
  patch?: Record<string, unknown>;
  links?: Array<{ rel: string; to_type: string; to_id?: string; to_external_id?: string }>;
};

/**
 * A list is mirrored when EventKit says it is shared, or when the owner has named its id.
 * A personal or local list with no sharees is left alone.
 */
export function shouldMirrorList(list: ReminderList, selected: Iterable<string> | null): boolean {
  const named = selected ? new Set(selected) : null;
  if (named && named.size > 0) return named.has(list.id);
  return list.shared === true;
}

export function reminderDrafts(
  lists: ReminderList[],
  existing: MirroredRow[],
  options: { sourceId: string; areaId?: string | null; tier?: string; selected?: Iterable<string> | null } ,
): ReminderDraft[] {
  const sourceId = options.sourceId;
  const areaId = options.areaId ?? null;
  const tier = options.tier ?? "household";
  const chosen = lists.filter((list) => shouldMirrorList(list, options.selected ?? null));
  const drafts: ReminderDraft[] = [];
  const byExternal = new Map(existing.filter((row) => row.external_id).map((row) => [row.external_id!, row]));

  for (const list of chosen) {
    const prior = byExternal.get(list.id);
    const properties = { plugin: "reminders", mirror: true };
    if (!prior) {
      drafts.push({
        op: "create",
        reason: "A shared list from Apple Reminders.",
        external_id: list.id,
        entity: {
          type: "project",
          kind: "list",
          title: list.title,
          status: "active",
          tier,
          area_id: areaId,
          source_id: sourceId,
          external_id: list.id,
          properties,
        },
      });
    } else if (prior.title !== list.title || prior.status === "done") {
      drafts.push({
        op: "update",
        reason: "The Reminders list changed.",
        external_id: list.id,
        id: prior.id,
        entity: { type: "project", title: list.title, external_id: list.id },
        patch: { title: list.title, ...(prior.status === "done" ? { status: "active" } : {}) },
      });
    }

    const seenItems = new Set<string>();
    for (const item of list.items) {
      if (!item.id || !item.title.trim()) continue;
      seenItems.add(item.id);
      const row = byExternal.get(item.id);
      const status = item.completed ? "done" : "open";
      const due = typeof item.due === "string" && item.due ? item.due : null;
      if (!row) {
        drafts.push({
          op: "create",
          reason: "An item from Apple Reminders.",
          external_id: item.id,
          entity: {
            type: "task",
            kind: "item",
            title: item.title.trim(),
            status,
            tier,
            area_id: areaId,
            source_id: sourceId,
            external_id: item.id,
            due_at: due,
            properties,
          },
          links: [{ rel: "part_of", to_type: "project", to_external_id: list.id }],
        });
      } else if (row.title !== item.title.trim() || row.status !== status || (row.due_at ?? null) !== due) {
        drafts.push({
          op: "update",
          reason: "A Reminders item changed.",
          external_id: item.id,
          id: row.id,
          entity: { type: "task", title: item.title.trim(), external_id: item.id },
          patch: { title: item.title.trim(), status, due_at: due },
        });
      }
    }

    for (const row of existing) {
      if (row.type !== "task" || row.kind !== "item" || !row.external_id) continue;
      if (row.parent_external_id !== list.id) continue;
      if (seenItems.has(row.external_id)) continue;
      if (row.status === "done") continue;
      drafts.push({
        op: "update",
        reason: "The item is no longer on the Reminders list.",
        external_id: row.external_id,
        id: row.id,
        entity: { type: "task", title: row.title, external_id: row.external_id },
        patch: { status: "done" },
      });
    }
  }

  // A list that has gone from Reminders is left as it is. A failed read must not empty the fridge.
  return drafts;
}
