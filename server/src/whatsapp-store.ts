import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

/**
 * Read-only access to the chats that WhatsApp for Mac keeps on this Mac.
 * The database and its WAL and SHM files are copied to a private temporary folder, the copy is opened,
 * and the copy is deleted afterwards. WhatsApp's own files are never opened by SQLite and never written.
 */

export type WhatsAppState = "ready" | "not_installed" | "no_database" | "no_permission" | "unexpected_schema" | "unreadable";

export type WhatsAppChat = {
  /** The chat session key inside the WhatsApp database (ZWACHATSESSION.Z_PK), as a string. */
  id: string;
  title: string;
  group: boolean;
  messages: number;
  last_message_at: string | null;
};

export type WhatsAppMessage = {
  id: string;
  chat_id: string;
  at: string | null;
  from_me: boolean;
  text: string;
};

export type WhatsAppProbe = {
  state: WhatsAppState;
  installed: boolean;
  readable: boolean;
  detail: string | null;
  database_modified_at: string | null;
  chats: number | null;
};

const APP_PATHS = ["/Applications/WhatsApp.app", join(homedir(), "Applications", "WhatsApp.app")];

export function defaultWhatsAppDatabase(): string {
  return join(homedir(), "Library", "Group Containers", "group.net.whatsapp.WhatsApp.shared", "ChatStorage.sqlite");
}

export function whatsAppInstalled(): boolean {
  return APP_PATHS.some((path) => existsSync(path));
}

/** Core Data stores dates as seconds since 1 January 2001. */
const APPLE_EPOCH_SECONDS = 978_307_200;

function appleDate(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date((value + APPLE_EPOCH_SECONDS) * 1000).toISOString();
}

function codeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return "";
}

function classify(error: unknown): { state: WhatsAppState; detail: string } {
  const code = codeOf(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === "EPERM" || code === "EACCES" || /authorization denied|not permitted|permission denied/i.test(message)) {
    return { state: "no_permission", detail: "macOS did not allow this process to read the WhatsApp database. Give the HMN server Full Disk Access." };
  }
  if (code === "ENOENT") return { state: "no_database", detail: "WhatsApp for Mac has no chat database on this Mac." };
  if (/no such table|no such column|not a database|file is encrypted/i.test(message)) {
    return { state: "unexpected_schema", detail: "The WhatsApp database does not have the tables this reader expects." };
  }
  return { state: "unreadable", detail: "The WhatsApp database could not be read." };
}

function statOrNull(path: string) {
  try {
    return statSync(path);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return null;
    throw error;
  }
}

/** Copy the database and its journal files into a new private folder. Returns the folder and the copied database. */
function copyDatabase(path: string): { dir: string; copy: string } {
  const dir = mkdtempSync(join(tmpdir(), "hmn-whatsapp-"));
  try {
    const copy = join(dir, "ChatStorage.sqlite");
    copyFileSync(path, copy);
    for (const suffix of ["-wal", "-shm"]) {
      if (statOrNull(path + suffix)) copyFileSync(path + suffix, copy + suffix);
    }
    return { dir, copy };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function columns(db: Database, table: string): Set<string> {
  const rows = db.query("PRAGMA table_info(" + table + ")").all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function checkSchema(db: Database) {
  const chat = columns(db, "ZWACHATSESSION");
  const message = columns(db, "ZWAMESSAGE");
  const needChat = ["Z_PK", "ZPARTNERNAME", "ZSESSIONTYPE"];
  const needMessage = ["Z_PK", "ZCHATSESSION", "ZMESSAGEDATE", "ZTEXT", "ZISFROMME"];
  if (!needChat.every((name) => chat.has(name)) || !needMessage.every((name) => message.has(name))) {
    throw new Error("no such table: unexpected WhatsApp schema");
  }
  return { chat, message };
}

/** Run work on a copy of the database, opened read-only, and delete the copy afterwards. */
export function withWhatsAppCopy<T>(path: string, work: (db: Database, schema: { chat: Set<string>; message: Set<string> }) => T): T {
  const { dir, copy } = copyDatabase(path);
  let db: Database | null = null;
  try {
    db = new Database(copy, { readonly: true });
    const schema = checkSchema(db);
    return work(db, schema);
  } finally {
    try {
      db?.close();
    } catch {
      // The copy is deleted below either way.
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Whether WhatsApp for Mac and its database are there, and whether this process can read them. Reads no chat text. */
export function probeWhatsApp(path = defaultWhatsAppDatabase()): WhatsAppProbe {
  const installed = whatsAppInstalled();
  let modified: string | null = null;
  try {
    const stat = statOrNull(path);
    if (!stat) {
      return {
        state: installed ? "no_database" : "not_installed",
        installed,
        readable: false,
        detail: installed ? "WhatsApp for Mac has no chat database on this Mac." : "WhatsApp for Mac is not installed on this Mac.",
        database_modified_at: null,
        chats: null,
      };
    }
    modified = stat.mtime.toISOString();
    const chats = withWhatsAppCopy(path, (db) => (db.query("SELECT COUNT(*) AS n FROM ZWACHATSESSION").get() as { n: number }).n);
    return { state: "ready", installed, readable: true, detail: null, database_modified_at: modified, chats };
  } catch (error) {
    const { state, detail } = classify(error);
    return { state, installed, readable: false, detail, database_modified_at: modified, chats: null };
  }
}

/** The chats, with names and counts but no message text, so the owner can choose which ones HMN may read. */
export function listWhatsAppChats(path = defaultWhatsAppDatabase()): WhatsAppChat[] {
  return withWhatsAppCopy(path, (db, schema) => {
    const removed = schema.chat.has("ZREMOVED") ? "WHERE COALESCE(c.ZREMOVED, 0) = 0" : "";
    const hasLast = schema.chat.has("ZLASTMESSAGEDATE");
    const last = hasLast ? "c.ZLASTMESSAGEDATE" : "NULL";
    const rows = db
      .query(
        "SELECT c.Z_PK AS pk, c.ZPARTNERNAME AS name, c.ZSESSIONTYPE AS session_type, " + last + " AS last_at, " +
          "(SELECT COUNT(*) FROM ZWAMESSAGE m WHERE m.ZCHATSESSION = c.Z_PK) AS messages " +
          "FROM ZWACHATSESSION c " + removed + " ORDER BY " + (hasLast ? "c.ZLASTMESSAGEDATE DESC" : "c.Z_PK"),
      )
      .all() as Array<{ pk: number; name: string | null; session_type: number | null; last_at: number | null; messages: number }>;
    return rows.map((row) => ({
      id: String(row.pk),
      title: (row.name ?? "").trim() || "Untitled chat",
      group: row.session_type === 1,
      messages: row.messages,
      last_message_at: appleDate(row.last_at),
    }));
  });
}

/**
 * The text messages of the chosen chats only, newest first. With no chosen chat, the database is not opened.
 * Media, stickers, and system messages without text are left out.
 */
export function readWhatsAppMessages(
  chosen: Iterable<string>,
  options: { path?: string; perChat?: number; since?: Date | null } = {},
): WhatsAppMessage[] {
  const ids = [...new Set(chosen)].filter((id) => /^\d+$/.test(id)).map(Number);
  if (ids.length === 0) return [];
  const perChat = Math.max(1, Math.min(options.perChat ?? 200, 1000));
  const since = options.since ? options.since.getTime() / 1000 - APPLE_EPOCH_SECONDS : null;
  return withWhatsAppCopy(options.path ?? defaultWhatsAppDatabase(), (db) => {
    const out: WhatsAppMessage[] = [];
    const statement = db.query(
      "SELECT Z_PK AS pk, ZCHATSESSION AS chat, ZMESSAGEDATE AS at, ZISFROMME AS from_me, ZTEXT AS text " +
        "FROM ZWAMESSAGE " +
        "WHERE ZCHATSESSION = ? AND ZTEXT IS NOT NULL AND TRIM(ZTEXT) <> '' AND (? IS NULL OR ZMESSAGEDATE >= ?) " +
        "ORDER BY ZMESSAGEDATE DESC LIMIT ?",
    );
    for (const id of ids) {
      const rows = statement.all(id, since, since, perChat) as Array<{ pk: number; chat: number; at: number | null; from_me: number | null; text: string }>;
      for (const row of rows) {
        out.push({ id: String(row.pk), chat_id: String(row.chat), at: appleDate(row.at), from_me: row.from_me === 1, text: row.text });
      }
    }
    return out;
  });
}
