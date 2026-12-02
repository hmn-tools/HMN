// The home-screen widget reads Personal and looks two weeks ahead. Lock and StandBy stay at Household.
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, type App } from "../src/app";
import { call } from "./helpers";

function clockedApp(iso: string) {
  return createApp({
    dataDir: mkdtempSync(join(tmpdir(), "hmn-widget-")),
    kek: randomBytes(32),
    now: () => new Date(iso),
    timeZone: "Asia/Hong_Kong",
    seed: "empty",
  });
}

const owner = (app: App) => ({ key: app.secrets!.owner, surface: "phone" });

async function event(app: App, title: string, due: string, tier: string, kind = "appointment") {
  const made = await call(app, "/api/v1/event", {
    method: "POST",
    ...owner(app),
    body: { title, due_at: due, status: "upcoming", kind, tier },
  });
  expect(made.status).toBe(201);
}

test("the home-screen widget lists later personal and household dates, and the lock stays at Household", async () => {
  // 13:00 in Hong Kong on Monday 30 November: nothing is due today, but tomorrow and later this week are not empty.
  const app = clockedApp("2026-11-30T05:00:00.000Z");
  try {
    await event(app, "Example personal fixture", "2026-12-01T00:30:00.000Z", "personal", "fixture");
    await event(app, "Example household outing", "2026-12-04T04:00:00.000Z", "household");
    await event(app, "Example private dinner", "2026-12-01T10:00:00.000Z", "private");
    const habit = await call(app, "/api/v1/habit", {
      method: "POST",
      ...owner(app),
      body: { title: "Example NexGard", status: "active", tier: "household", properties: { day_of_month: 1 } },
    });
    expect(habit.status).toBe(201);

    const widget = await call(app, "/api/v1/screens/today", { key: app.secrets!.owner, surface: "widget" });
    expect(widget.status).toBe(200);
    const body = widget.json as {
      ceiling: string;
      due_count: number;
      next: { title: string; subtitle: string } | null;
      sections: Array<{ id: string; items: Array<{ title: string; subtitle: string }> }>;
    };
    expect(body.ceiling).toBe("personal");
    expect(body.due_count).toBe(0);
    expect(body.next?.title).toBe("Example personal fixture");
    expect(body.next?.subtitle).toBe("TUE 01/12 08:30");
    const coming = body.sections.find((section) => section.id === "coming");
    expect(coming?.items.some((item) => item.title === "Example household outing" && item.subtitle === "FRI 04/12 12:00")).toBe(true);
    expect(coming?.items.some((item) => item.title === "Example NexGard" && item.subtitle === "TUE 01/12")).toBe(true);
    expect((widget.json as { date_label: string }).date_label).toBe("MON 30/11");
    expect(JSON.stringify(widget.json)).not.toContain("Example private dinner");

    const phone = await call(app, "/api/v1/screens/today", { key: app.secrets!.owner, surface: "phone" });
    expect(phone.status).toBe(200);
    const phoneBody = phone.json as {
      ceiling: string;
      date_label: string;
      next: { title: string; subtitle: string } | null;
      sections: Array<{ id: string; items: Array<{ title: string; subtitle: string }> }>;
    };
    expect(phoneBody.ceiling).toBe("private");
    expect(phoneBody.date_label).toBe("MON 30/11");
    expect(phoneBody.next?.title).toBe("Example personal fixture");
    expect(phoneBody.next?.subtitle).toBe("TUE 01/12 08:30");
    const phoneComing = phoneBody.sections.find((section) => section.id === "coming");
    const phoneIds = phoneBody.sections.map((section) => section.id);
    expect(phoneIds.indexOf("coming")).toBeGreaterThanOrEqual(0);
    if (phoneIds.includes("routines")) {
      expect(phoneIds.indexOf("coming")).toBeLessThan(phoneIds.indexOf("routines"));
    }
    expect(phoneComing?.items.some((item) => item.title === "Example household outing" && item.subtitle === "FRI 04/12 12:00")).toBe(true);
    // The phone can see Private; the widget cannot, and Lock stays at Household.
    expect(phoneComing?.items.some((item) => item.title === "Example private dinner")).toBe(true);

    const lock = await call(app, "/api/v1/screens/lock", { key: app.secrets!.owner, surface: "lock" });
    expect(lock.status).toBe(200);
    const card = lock.json as { ceiling: string; next: { title: string; subtitle: string } | null };
    expect(card.ceiling).toBe("household");
    expect(card.next?.title).toBe("Example NexGard");
    expect(card.next?.subtitle).toBe("TUE 01/12");
    expect(JSON.stringify(lock.json)).not.toContain("Example personal fixture");
    expect(JSON.stringify(lock.json)).not.toContain("Example private dinner");
  } finally {
    app.close();
  }
});
