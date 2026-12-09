import { afterAll, beforeAll, expect, test } from "bun:test";
import { call, testApp } from "./helpers";
import type { App } from "../src/app";
import { isTravelCapture, travelDueAt, travelSafeTitle } from "../src/inbox";

let app: App;
beforeAll(() => {
  app = testApp();
});
afterAll(() => app.close());

test("booking words from email become a trip suggestion", () => {
  expect(isTravelCapture("Your flight confirmation to Brisbane on 2026-11-12. Confirmation code ABCDEF.", "email")).toBe(true);
  expect(travelSafeTitle("Flight confirmation to Brisbane. Confirmation code ABCDEF.")).toBe("Trip to Brisbane");
  expect(travelDueAt("Arrive 2026-11-12 at 10:00")).toBe("2026-11-12");
  expect(isTravelCapture("We should trip over to the shops", "app")).toBe(false);
});

test("an email booking is accepted as a Household trip for the fridge", async () => {
  const captured = await call(app, "/api/v1/inbox/in", {
    method: "POST",
    key: app.secrets!.owner,
    surface: "phone",
    body: {
      text: "Booking confirmation: flight to Brisbane on 2026-11-12. Confirmation code ZXCVBN.",
      source: "email",
    },
  });
  expect(captured.status).toBe(201);
  const item = captured.json as { id: string; suggestion: { route: string; label: string; due_at?: string } | null };
  expect(item.suggestion?.route).toBe("trip");
  expect(item.suggestion?.due_at).toBe("2026-11-12");

  const accepted = await call(app, `/api/v1/inbox/${item.id}/process`, {
    method: "POST",
    key: app.secrets!.owner,
    surface: "phone",
    body: { action: "accept" },
  });
  expect(accepted.status).toBe(200);
  const done = accepted.json as { result_type: string; result_id: string };
  expect(done.result_type).toBe("event");

  const event = await call(app, `/api/v1/event/${done.result_id}`, { key: app.secrets!.owner, surface: "phone" });
  expect(event.status).toBe(200);
  const row = event.json as { title: string; tier: string; kind: string; due_at: string | null; area_id: string | null };
  expect(row.kind).toBe("trip");
  expect(row.tier).toBe("household");
  expect(row.title).toBe("Trip to Brisbane");
  expect(row.title).not.toContain("ZXCVBN");
  expect(row.due_at).toBe("2026-11-12");
  expect(row.area_id).toBe("area_home");

  const lock = await call(app, "/api/v1/screens/lock", { key: app.secrets!.owner, surface: "lock" });
  expect(lock.status).toBe(200);
  expect(lock.text).toContain("Trip to Brisbane");
  expect(lock.text).not.toContain("ZXCVBN");

  // Display is Public; Household travel shows on the phone Travel section and on Lock / the fridge.
  const phone = await call(app, "/api/v1/screens/today", { key: app.secrets!.owner, surface: "phone" });
  expect(phone.text).toContain("Trip to Brisbane");
  expect(phone.text).toContain("Travel");
  expect(phone.text).not.toContain("ZXCVBN");
});

test("a photo attachment keeps its bytes, and the list omits them", async () => {
  const data = Buffer.from("fake-jpeg-bytes").toString("base64");
  const captured = await call(app, "/api/v1/inbox", {
    method: "POST",
    key: app.secrets!.owner,
    surface: "phone",
    body: {
      text: "Petrol receipt",
      source: "share",
      attachments: [{ kind: "photo", name: "receipt.jpg", content_type: "image/jpeg", data_base64: data }],
    },
  });
  expect(captured.status).toBe(201);
  const item = captured.json as { id: string; attachments: Array<{ name: string; has_data?: boolean; data_base64?: string }> };
  expect(item.attachments[0]?.name).toBe("receipt.jpg");
  expect(item.attachments[0]?.has_data).toBe(true);
  expect(item.attachments[0]?.data_base64).toBeUndefined();

  const raw = app.store.db.query("SELECT attachments FROM inbox_items WHERE id = ?").get(item.id) as { attachments: string };
  expect(raw.attachments).toContain(data);

  const accepted = await call(app, `/api/v1/inbox/${item.id}/process`, {
    method: "POST",
    key: app.secrets!.owner,
    surface: "phone",
    body: { action: "accept", route: "note" },
  });
  expect(accepted.status).toBe(200);
  const noteId = (accepted.json as { result_id: string }).result_id;
  const note = await call(app, `/api/v1/note/${noteId}`, { key: app.secrets!.owner, surface: "phone" });
  const props = (note.json as { properties: { attachments?: Array<{ data_base64?: string; name: string }> } }).properties;
  expect(props.attachments?.[0]?.name).toBe("receipt.jpg");
  expect(props.attachments?.[0]?.data_base64).toBe(data);
});
