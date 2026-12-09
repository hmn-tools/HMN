import { afterAll, beforeAll, expect, test } from "bun:test";
import { call, testApp } from "./helpers";
import type { App } from "../src/app";

let app: App;
beforeAll(() => {
  app = testApp();
});
afterAll(() => app.close());

test("a Personal calendar event stays off Lock and the display", async () => {
  const work = await call(app, "/api/v1/event", {
    method: "POST",
    key: app.secrets!.owner,
    surface: "phone",
    body: {
      title: "Example work sync",
      kind: "appointment",
      status: "upcoming",
      tier: "personal",
      due_at: "2026-11-11T09:00:00.000Z",
      area_id: "area_work",
    },
  });
  expect(work.status).toBe(201);

  const lock = await call(app, "/api/v1/screens/lock", { key: app.secrets!.owner, surface: "lock" });
  expect(lock.text).not.toContain("Example work sync");
  const display = await call(app, "/api/v1/screens/today", { key: app.secrets!.owner, surface: "display" });
  expect(display.text).not.toContain("Example work sync");
  const phone = await call(app, "/api/v1/screens/today", { key: app.secrets!.owner, surface: "phone" });
  expect(phone.text).toContain("Example work sync");
});
