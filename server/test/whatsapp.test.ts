import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { createApp, type App } from "../src/app";
import { listWhatsAppChats, probeWhatsApp, readWhatsAppMessages } from "../src/whatsapp-store";
import { findingTier, parseChoices, whatsAppDrafts } from "../src/plugins/whatsapp";
import { call } from "./helpers";

/** A fixture with the tables and columns WhatsApp for Mac uses. All names and text are made up. */
function fixture(options: { wal?: boolean; schema?: boolean } = {}): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), "hmn-wa-fixture-"));
  const path = join(dir, "ChatStorage.sqlite");
  const db = new Database(path, { create: true });
  if (options.wal) db.exec("PRAGMA journal_mode = WAL;");
  if (options.schema === false) {
    db.exec("CREATE TABLE OTHER (x);");
    db.close();
    return { dir, path };
  }
  db.exec(
    "CREATE TABLE ZWACHATSESSION (Z_PK INTEGER PRIMARY KEY, ZSESSIONTYPE INTEGER, ZREMOVED INTEGER, ZLASTMESSAGEDATE REAL, ZCONTACTJID TEXT, ZPARTNERNAME TEXT);" +
      "CREATE TABLE ZWAMESSAGE (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZMESSAGEDATE REAL, ZISFROMME INTEGER, ZTEXT TEXT);",
  );
  // Apple epoch seconds for 1 December 2026 00:00 UTC.
  const base = Date.UTC(2026, 11, 1) / 1000 - 978_307_200;
  db.exec(
    "INSERT INTO ZWACHATSESSION VALUES (1, 0, 0, " + (base + 300) + ", 'fixture-a', 'Fixture Alice')," +
      "(2, 1, 0, " + (base + 200) + ", 'fixture-b', 'Fixture Group')," +
      "(3, 0, 0, " + (base + 100) + ", 'fixture-c', 'Fixture Carol')," +
      "(4, 0, 1, " + base + ", 'fixture-d', 'Fixture Removed');",
  );
  db.exec(
    "INSERT INTO ZWAMESSAGE VALUES (10, 1, " + (base + 100) + ", 0, 'Fixture alice one')," +
      "(11, 1, " + (base + 300) + ", 1, 'Fixture alice two')," +
      "(12, 1, " + (base + 250) + ", 0, NULL)," +
      "(20, 2, " + (base + 200) + ", 0, 'Fixture group text')," +
      "(30, 3, " + (base + 100) + ", 0, 'Fixture carol text')," +
      "(40, 4, " + base + ", 0, 'Fixture removed text');",
  );
  db.close();
  return { dir, path };
}

function digest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function owner(app: App) {
  return { key: app.secrets!.owner, surface: "phone" };
}

function appWith(path: string | null) {
  const dataDir = mkdtempSync(join(tmpdir(), "hmn-wa-app-"));
  const app = createApp({ dataDir, kek: randomBytes(32), now: () => new Date("2026-12-14T02:00:00.000Z"), timeZone: "Asia/Hong_Kong", seed: "empty" });
  app.hmn.whatsappDatabasePath = path;
  app.hmn.remindersWriteBack = false;
  return { app, dataDir };
}

test("the probe and the chat list read a copy, include WAL contents, and leave the original files unchanged", () => {
  const { dir, path } = fixture({ wal: true });
  // Keep a WAL that has not been checkpointed by writing through a second connection held open.
  const writer = new Database(path);
  writer.exec("PRAGMA journal_mode = WAL; INSERT INTO ZWAMESSAGE VALUES (13, 1, 0, 0, 'Fixture wal text');");
  const before = readdirSync(dir).sort().map((name) => [name, digest(join(dir, name)), statSync(join(dir, name)).mtimeMs]);
  const tempsBefore = readdirSync(tmpdir()).filter((name) => name.startsWith("hmn-whatsapp-")).length;

  const probe = probeWhatsApp(path);
  expect(probe.state).toBe("ready");
  expect(probe.readable).toBe(true);
  expect(probe.chats).toBe(4);

  const chats = listWhatsAppChats(path);
  expect(chats.map((chat) => chat.id)).toEqual(["1", "2", "3"]);
  expect(chats[0]!.messages).toBe(4);
  expect(chats[1]!.group).toBe(true);
  expect(chats[0]!.last_message_at).toBe("2026-12-01T00:05:00.000Z");
  expect(JSON.stringify(chats)).not.toContain("Fixture alice");

  const messages = readWhatsAppMessages(["1"], { path });
  expect(messages.map((message) => message.text)).toContain("Fixture wal text");
  expect(messages.every((message) => message.chat_id === "1")).toBe(true);
  expect(messages.some((message) => message.text.includes("group"))).toBe(false);

  const after = readdirSync(dir).sort().map((name) => [name, digest(join(dir, name)), statSync(join(dir, name)).mtimeMs]);
  expect(after).toEqual(before);
  expect(readdirSync(tmpdir()).filter((name) => name.startsWith("hmn-whatsapp-")).length).toBe(tempsBefore);
  writer.close();
});

test("no chosen chat means no message is read", () => {
  const { path } = fixture();
  expect(readWhatsAppMessages([], { path })).toEqual([]);
  expect(readWhatsAppMessages(["not-a-number"], { path: "/nonexistent/ChatStorage.sqlite" })).toEqual([]);
});

test("a missing database, an unexpected schema, and a database without permission are reported, not thrown", () => {
  const missing = probeWhatsApp(join(tmpdir(), "hmn-wa-missing-" + Date.now(), "ChatStorage.sqlite"));
  expect(missing.readable).toBe(false);
  expect(["no_database", "not_installed"]).toContain(missing.state);

  const odd = fixture({ schema: false });
  expect(probeWhatsApp(odd.path).state).toBe("unexpected_schema");

  const locked = fixture();
  chmodSync(locked.path, 0o000);
  const probe = probeWhatsApp(locked.path);
  chmodSync(locked.path, 0o600);
  if (process.getuid?.() !== 0) {
    expect(probe.state).toBe("no_permission");
    expect(probe.readable).toBe(false);
  }
});

test("choices drop bad ids, and a tier below Personal becomes Private", () => {
  expect(parseChoices(null)).toEqual([]);
  expect(
    parseChoices([
      { id: "1", tier: "personal" },
      { id: "2", tier: "public" },
      { id: "3", tier: "household" },
      { id: "x", tier: "private" },
      { id: "4", tier: "sealed" },
      { id: "1", tier: "private" },
    ]),
  ).toEqual([
    { id: "1", tier: "private" },
    { id: "2", tier: "private" },
    { id: "3", tier: "private" },
    { id: "4", tier: "sealed" },
  ]);
  expect(findingTier("private", "public")).toBe("private");
  expect(findingTier("personal", "sealed")).toBe("sealed");
  expect(findingTier("household", null)).toBe("private");
});

test("findings become drafts only for chosen chats, at the chat tier or stricter", () => {
  const drafts = whatsAppDrafts(
    [
      { chat_id: "1", type: "task", title: "Fixture task", message_ids: ["11"] },
      { chat_id: "2", type: "note", title: "Fixture not chosen" },
      { chat_id: "1", type: "event", title: "Fixture event", tier: "sealed" },
    ],
    [{ id: "1", tier: "personal" }],
    "source_whatsapp",
  );
  expect(drafts.map((draft) => [draft.entity.title, draft.entity.tier])).toEqual([
    ["Fixture task", "personal"],
    ["Fixture event", "sealed"],
  ]);
  expect(whatsAppDrafts([{ chat_id: "1", type: "task", title: "Fixture task" }], [], null)).toEqual([]);
});

test("WhatsApp is off until the owner chooses chats, and only the owner on a Private surface can see the list", async () => {
  const { path } = fixture();
  const { app } = appWith(path);
  try {
    const status = await call(app, "/api/v1/whatsapp", owner(app));
    expect(status.status).toBe(200);
    const body = status.json as { enabled: boolean; readable: boolean; chosen: unknown[]; chats: Array<{ id: string; chosen: boolean }> };
    expect(body.readable).toBe(true);
    expect(body.enabled).toBe(false);
    expect(body.chosen).toEqual([]);
    expect(body.chats.map((chat) => chat.id)).toEqual(["1", "2", "3"]);
    expect(app.hmn.whatsappMessagesForLocalReader()).toEqual([]);

    const agent = await call(app, "/api/v1/whatsapp", { key: app.secrets!.agent, surface: "mcp" });
    expect(agent.status).toBe(403);
    expect(JSON.stringify(agent.json)).not.toContain("Fixture");

    const lock = await call(app, "/api/v1/whatsapp", { ...owner(app), surface: "lock" });
    expect(lock.status).toBe(403);
    const widget = await call(app, "/api/v1/whatsapp", { ...owner(app), surface: "widget" });
    expect(widget.status).toBe(403);

    const sources = app.hmn.store.db.query("SELECT COUNT(*) AS n FROM entities WHERE kind = 'whatsapp'").get() as { n: number };
    expect(sources.n).toBe(0);
  } finally {
    app.close();
  }
});

test("choosing chats keeps the choice sealed, refuses Public and Household, and reads only chosen chats", async () => {
  const { path } = fixture();
  const { app, dataDir } = appWith(path);
  try {
    for (const tier of ["public", "household"]) {
      const bad = await call(app, "/api/v1/whatsapp", { method: "POST", ...owner(app), body: { chats: [{ id: "1", tier }] } });
      expect(bad.status).toBe(422);
    }
    const agent = await call(app, "/api/v1/whatsapp", { method: "POST", key: app.secrets!.agent, surface: "mcp", body: { chats: [{ id: "1" }] } });
    expect(agent.status).toBe(403);

    const chosen = await call(app, "/api/v1/whatsapp", { method: "POST", ...owner(app), body: { chats: [{ id: "2" }, { id: "1", tier: "personal" }] } });
    expect(chosen.status).toBe(200);
    const body = chosen.json as { enabled: boolean; chosen: Array<{ id: string; tier: string }>; chats: Array<{ id: string; chosen: boolean; tier: string | null }> };
    expect(body.enabled).toBe(true);
    expect(body.chosen).toEqual([
      { id: "2", tier: "private" },
      { id: "1", tier: "personal" },
    ]);
    expect(body.chats.find((chat) => chat.id === "3")!.chosen).toBe(false);

    const source = app.hmn.store.db.query("SELECT tier, properties FROM entities WHERE kind = 'whatsapp'").get() as { tier: string; properties: string };
    expect(source.tier).toBe("private");
    expect(source.properties).not.toContain('"chats":[');

    const messages = app.hmn.whatsappMessagesForLocalReader();
    expect(new Set(messages.map((message) => message.chat_id))).toEqual(new Set(["1", "2"]));
    expect(messages.some((message) => message.text.includes("carol"))).toBe(false);

    // Nothing from WhatsApp is on the graph or waiting in Review yet.
    const rows = app.hmn.store.db.query("SELECT COUNT(*) AS n FROM entities WHERE source_id IN (SELECT id FROM entities WHERE kind = 'whatsapp')").get() as { n: number };
    expect(rows.n).toBe(0);
    const proposals = app.hmn.store.db.query("SELECT COUNT(*) AS n FROM proposals").get() as { n: number };
    expect(proposals.n).toBe(0);

    const off = await call(app, "/api/v1/whatsapp", { method: "POST", ...owner(app), body: { chats: [] } });
    expect((off.json as { enabled: boolean }).enabled).toBe(false);
    expect(app.hmn.whatsappMessagesForLocalReader()).toEqual([]);
    expect(existsSync(dataDir)).toBe(true);
  } finally {
    app.close();
  }
});

test("findings from chosen chats wait as proposals at the chat tier, and unchosen chats file nothing", async () => {
  const { path } = fixture();
  const { app } = appWith(path);
  try {
    await call(app, "/api/v1/whatsapp", { method: "POST", ...owner(app), body: { chats: [{ id: "1", tier: "personal" }] } });
    const filed = app.hmn.proposeWhatsAppFindings([
      { chat_id: "1", type: "task", title: "Fixture whatsapp task", message_ids: ["11"] },
      { chat_id: "3", type: "note", title: "Fixture unchosen note" },
    ]);
    expect(filed.length).toBe(1);
    expect(filed[0]!.status).toBe("pending");
    const again = app.hmn.proposeWhatsAppFindings([{ chat_id: "1", type: "task", title: "Fixture whatsapp task", message_ids: ["11"] }]);
    expect(again[0]!.id).toBe(filed[0]!.id);

    const rows = app.hmn.store.db.query("SELECT status, tier FROM proposals WHERE source = 'plugin:whatsapp'").all() as Array<{ status: string; tier: string }>;
    expect(rows).toEqual([{ status: "pending", tier: "personal" }]);
    const written = app.hmn.store.db.query("SELECT COUNT(*) AS n FROM entities WHERE title LIKE 'Fixture%'").get() as { n: number };
    expect(written.n).toBe(0);

    for (const surface of ["lock", "widget", "display"]) {
      const screen = await call(app, "/api/v1/screens/today", { ...owner(app), surface });
      expect(JSON.stringify(screen.json)).not.toContain("Fixture whatsapp task");
    }
  } finally {
    app.close();
  }
});

test("an unreadable database is reported through the API without chat names", async () => {
  const locked = fixture();
  chmodSync(locked.path, 0o000);
  const { app } = appWith(locked.path);
  try {
    const status = await call(app, "/api/v1/whatsapp", owner(app));
    chmodSync(locked.path, 0o600);
    expect(status.status).toBe(200);
    const body = status.json as { readable: boolean; chats: unknown[] };
    if (process.getuid?.() !== 0) expect(body.readable).toBe(false);
    expect(body.chats).toEqual([]);
  } finally {
    app.close();
  }
});


test("a chat chosen at Sealed files a Sealed proposal that waits, and a Private chat stays Private", async () => {
  const { path } = fixture();
  const { app } = appWith(path);
  try {
    await call(app, "/api/v1/whatsapp", { method: "POST", ...owner(app), body: { chats: [{ id: "1", tier: "sealed" }, { id: "2", tier: "private" }] } });
    const filed = app.hmn.proposeWhatsAppFindings([
      { chat_id: "1", type: "note", title: "Fixture sealed note", message_ids: ["11"] },
      { chat_id: "2", type: "note", title: "Fixture private note", message_ids: ["20"] },
    ]);
    expect(filed.map((item) => item.status)).toEqual(["pending", "pending"]);
    const rows = app.hmn.store.db.query("SELECT tier, status FROM proposals WHERE source = 'plugin:whatsapp' ORDER BY tier").all();
    expect(rows).toEqual([{ tier: "private", status: "pending" }, { tier: "sealed", status: "pending" }]);
    const phone = await call(app, "/api/v1/proposals?status=pending", owner(app));
    expect(JSON.stringify(phone.json)).not.toContain("Fixture sealed note");
  } finally {
    app.close();
  }
});
