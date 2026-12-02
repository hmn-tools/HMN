import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import type { ReminderList } from "./plugins/reminders";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "bin", "hmn-reminders.swift");
const plist = join(here, "..", "bin", "hmn-reminders-Info.plist");
const entitlements = join(here, "..", "bin", "hmn-reminders.entitlements");

const appDir = join(here, "..", "bin", "HMNReminders.app");
const macOSDir = join(appDir, "Contents", "MacOS");
const bundledPlist = join(appDir, "Contents", "Info.plist");
export const remindersHelperPath = join(macOSDir, "hmn-reminders");

export type RemindersSnapshot = { auth: string; lists: ReminderList[] };

/** The compiled helper, rebuilt when the Swift source is newer. */
export function ensureRemindersHelper(): { ok: boolean; path: string; error?: string } {
  if (process.platform !== "darwin") return { ok: false, path: remindersHelperPath, error: "Reminders can be read only on the Mac." };
  try {
    const stale =
      !existsSync(remindersHelperPath) ||
      (existsSync(source) && statSync(source).mtimeMs > statSync(remindersHelperPath).mtimeMs) ||
      (existsSync(plist) && (!existsSync(bundledPlist) || statSync(plist).mtimeMs > statSync(bundledPlist).mtimeMs));
    if (stale) {
      if (!existsSync(source)) return { ok: false, path: remindersHelperPath, error: "The Reminders helper source is missing." };
      mkdirSync(macOSDir, { recursive: true });
      if (existsSync(plist)) copyFileSync(plist, bundledPlist);
      const args = ["-O", "-o", remindersHelperPath, source, "-framework", "EventKit"];
      if (existsSync(plist)) args.push("-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", plist);
      const built = spawnSync("swiftc", args, { encoding: "utf8", timeout: 120_000 });
      if (built.status !== 0) {
        const detail = (built.stderr || built.stdout || "swiftc failed").trim().slice(0, 300);
        return { ok: false, path: remindersHelperPath, error: detail };
      }
      const sign = ["-s", "-", "--force", "--deep", "-i", "tools.hmn.reminders"];
      if (existsSync(entitlements)) sign.push("--entitlements", entitlements);
      sign.push(appDir);
      spawnSync("codesign", sign, { encoding: "utf8", timeout: 20_000 });

    }
    return { ok: existsSync(remindersHelperPath), path: remindersHelperPath };
  } catch (error) {
    return { ok: false, path: remindersHelperPath, error: error instanceof Error ? error.message : "The Reminders helper could not be built." };
  }
}

function runHelper(args: string[], timeout = 45_000): { status: number; stdout: string; stderr: string } {
  const ready = ensureRemindersHelper();
  if (!ready.ok) return { status: 1, stdout: "", stderr: ready.error ?? "The Reminders helper is not ready." };
  const result = spawnSync(ready.path, args, { encoding: "utf8", timeout });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function readReminders(): RemindersSnapshot {
  const result = runHelper(["read"], 60_000);
  if (result.status !== 0) {
    return { auth: "error", lists: [] };
  }
  try {
    const parsed = JSON.parse(result.stdout) as { auth?: string; lists?: ReminderList[] };
    return { auth: typeof parsed.auth === "string" ? parsed.auth : "error", lists: Array.isArray(parsed.lists) ? parsed.lists : [] };
  } catch {
    return { auth: "error", lists: [] };
  }
}

export function remindersAuth(): string {
  const result = runHelper(["status"], 10_000);
  if (result.status !== 0) return "error";
  try {
    const parsed = JSON.parse(result.stdout) as { auth?: string };
    return typeof parsed.auth === "string" ? parsed.auth : "error";
  } catch {
    return "error";
  }
}

/**
 * Ask EventKit for access. The helper is started as its own GUI launchd job so the
 * permission sheet is attributed to HMN Reminders, not to the process that asked.
 */
export function requestRemindersAccess(): string {
  const ready = ensureRemindersHelper();
  if (!ready.ok) return "error";
  const uid = typeof process.getuid === "function" ? process.getuid() : Number(process.env.UID || 0);
  if (!uid) {
    const result = runHelper(["request"], 70_000);
    try {
      const parsed = JSON.parse(result.stdout) as { auth?: string };
      return typeof parsed.auth === "string" ? parsed.auth : "error";
    } catch {
      return "error";
    }
  }
  const dir = join(tmpdir(), `hmn-reminders-request-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const plist = join(dir, "job.plist");
  const out = join(dir, "out.json");
  const err = join(dir, "err.txt");
  const label = `tools.hmn.reminders.request.${process.pid}`;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array>
    <string>${ready.path}</string><string>request</string>
  </array>
  <key>StandardOutPath</key><string>${out}</string>
  <key>StandardErrorPath</key><string>${err}</string>
  <key>RunAtLoad</key><true/>
</dict></plist>
`;
  try {
    writeFileSync(plist, body);
    spawnSync("launchctl", ["bootout", `gui/${uid}/${label}`], { encoding: "utf8", timeout: 5_000 });
    const loaded = spawnSync("launchctl", ["bootstrap", `gui/${uid}`, plist], { encoding: "utf8", timeout: 10_000 });
    if (loaded.status !== 0) return "error";
    const deadline = Date.now() + 70_000;
    while (Date.now() < deadline) {
      if (existsSync(out) && statSync(out).size > 0) break;
      spawnSync("sleep", ["1"]);
    }
    spawnSync("launchctl", ["bootout", `gui/${uid}/${label}`], { encoding: "utf8", timeout: 5_000 });
    const stdout = existsSync(out) ? readFileSync(out, "utf8") : "";
    const parsed = JSON.parse(stdout) as { auth?: string };
    return typeof parsed.auth === "string" ? parsed.auth : "error";
  } catch {
    return "error";
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function writeReminderCompleted(externalId: string, done: boolean): void {
  const result = runHelper(["complete", externalId, done ? "true" : "false"], 45_000);
  if (result.status !== 0) {
    const message = (result.stderr || result.stdout || "The reminder could not be updated.").trim();
    throw new Error(message.slice(0, 200));
  }
}

export function canReadReminders(auth: string): boolean {
  return auth === "fullAccess" || auth === "authorized";
}
