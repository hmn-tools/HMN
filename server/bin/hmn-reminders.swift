import EventKit
import Foundation

/// A small tool the HMN server runs on the mini. It reads Apple Reminders and can mark one done.
/// It prints JSON on stdout. It never prints a secret.

let store = EKEventStore()

func authName(_ status: EKAuthorizationStatus) -> String {
  switch status {
  case .notDetermined: return "notDetermined"
  case .restricted: return "restricted"
  case .denied: return "denied"
  case .fullAccess: return "fullAccess"
  case .writeOnly: return "writeOnly"
  case .authorized: return "authorized"
  @unknown default: return "unknown"
  }
}

func currentAuth() -> EKAuthorizationStatus {
  EKEventStore.authorizationStatus(for: .reminder)
}

func canRead(_ status: EKAuthorizationStatus) -> Bool {
  status == .fullAccess || status == .authorized
}

func requestAccess() -> (EKAuthorizationStatus, Bool, String) {
  let status = currentAuth()
  if status != .notDetermined { return (status, false, "") }
  var granted = false
  var message = ""
  var done = false
  if #available(macOS 14.0, *) {
    store.requestFullAccessToReminders { ok, error in
      granted = ok
      message = error?.localizedDescription ?? ""
      done = true
    }
  } else {
    store.requestAccess(to: .reminder) { ok, error in
      granted = ok
      message = error?.localizedDescription ?? ""
      done = true
    }
  }
  // The permission sheet is presented on the main run loop. A semaphore on this thread would hide it.
  let deadline = Date().addingTimeInterval(60)
  while !done && Date() < deadline {
    RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.2))
  }
  return (currentAuth(), granted, message)
}

func sourceTypeName(_ type: EKSourceType) -> String {
  switch type {
  case .local: return "local"
  case .exchange: return "exchange"
  case .calDAV: return "caldav"
  case .mobileMe: return "icloud"
  case .subscribed: return "subscribed"
  case .birthdays: return "birthdays"
  default: return "other"
  }
}

/// True when EventKit exposes at least one sharee on the list. A personal iCloud list has none.
func listIsShared(_ calendar: EKCalendar) -> Bool {
  if let sharees = calendar.value(forKey: "sharees") as? [Any], !sharees.isEmpty { return true }
  return false
}

func shareeCount(_ calendar: EKCalendar) -> Int {
  (calendar.value(forKey: "sharees") as? [Any])?.count ?? 0
}

func iso(_ date: Date?) -> String? {
  guard let date else { return nil }
  return ISO8601DateFormatter().string(from: date)
}

func fetchReminders(in calendar: EKCalendar) -> [EKReminder] {
  let lock = DispatchSemaphore(value: 0)
  var found: [EKReminder] = []
  store.fetchReminders(matching: store.predicateForReminders(in: [calendar])) { rows in
    found = (rows as? [EKReminder]) ?? []
    lock.signal()
  }
  _ = lock.wait(timeout: .now() + 30)
  return found
}

func itemId(_ reminder: EKReminder) -> String {
  if let external = reminder.calendarItemExternalIdentifier, !external.isEmpty { return external }
  return reminder.calendarItemIdentifier
}

func readLists() -> [[String: Any]] {
  let calendars = store.calendars(for: .reminder).sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
  var lists: [[String: Any]] = []
  for calendar in calendars {
    let reminders = fetchReminders(in: calendar)
    let open = reminders.filter { !$0.isCompleted }
    let done = reminders.filter { $0.isCompleted }
    // Keep recent done items so "Again" still works, not the whole history.
    let recentDone = done.sorted { ($0.completionDate ?? .distantPast) > ($1.completionDate ?? .distantPast) }.prefix(20)
    let shown = open + Array(recentDone)
    let items: [[String: Any]] = shown.map { reminder in
      var item: [String: Any] = [
        "id": itemId(reminder),
        "title": reminder.title ?? "",
        "completed": reminder.isCompleted,
      ]
      if let due = reminder.dueDateComponents?.date { item["due"] = iso(due) as Any }
      if let updated = reminder.lastModifiedDate { item["updated_at"] = iso(updated) as Any }
      return item
    }
    lists.append([
      "id": calendar.calendarIdentifier,
      "title": calendar.title,
      "source": calendar.source.title,
      "source_type": sourceTypeName(calendar.source.sourceType),
      "shared": listIsShared(calendar),
      "sharees": shareeCount(calendar),
      "modifiable": calendar.allowsContentModifications,
      "open": open.count,
      "done": done.count,
      "items": items,
    ])
  }
  return lists
}

func findReminder(externalId: String) -> EKReminder? {
  let lock = DispatchSemaphore(value: 0)
  var found: [EKReminder] = []
  store.fetchReminders(matching: store.predicateForReminders(in: nil)) { rows in
    found = (rows as? [EKReminder]) ?? []
    lock.signal()
  }
  _ = lock.wait(timeout: .now() + 30)
  return found.first { itemId($0) == externalId }
}

func setCompleted(externalId: String, done: Bool) throws {
  guard let reminder = findReminder(externalId: externalId) else {
    throw NSError(domain: "tools.hmn.reminders", code: 404, userInfo: [NSLocalizedDescriptionKey: "That reminder is not there."])
  }
  reminder.isCompleted = done
  if done {
    if reminder.completionDate == nil { reminder.completionDate = Date() }
  } else {
    reminder.completionDate = nil
  }
  try store.save(reminder, commit: true)
}

func printJSON(_ value: Any) {
  let data = try! JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data("\n".utf8))
}

let args = Array(CommandLine.arguments.dropFirst())
let command = args.first ?? "read"

switch command {
case "status":
  printJSON(["auth": authName(currentAuth()), "bundle_id": Bundle.main.bundleIdentifier ?? ""])
case "request":
  let (status, granted, message) = requestAccess()
  var payload: [String: Any] = [
    "auth": authName(status),
    "granted": granted,
    "bundle_id": Bundle.main.bundleIdentifier ?? "",
  ]
  if !message.isEmpty { payload["error"] = message }
  printJSON(payload)
case "read":
  let status = currentAuth()
  if !canRead(status) {
    printJSON(["auth": authName(status), "lists": []])
    break
  }
  printJSON(["auth": authName(status), "lists": readLists()])
case "complete":
  // complete <external_id> true|false
  let status = currentAuth()
  guard canRead(status) else {
    fputs("reminders access is not granted\n", stderr)
    exit(2)
  }
  guard args.count >= 3 else {
    fputs("usage: hmn-reminders complete <id> true|false\n", stderr)
    exit(2)
  }
  let done = args[2] == "true"
  do {
    try setCompleted(externalId: args[1], done: done)
    printJSON(["ok": true, "id": args[1], "completed": done])
  } catch {
    fputs("\(error.localizedDescription)\n", stderr)
    exit(1)
  }
default:
  fputs("usage: hmn-reminders status|request|read|complete\n", stderr)
  exit(2)
}
