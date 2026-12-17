import SwiftUI

struct ConnectedView: View {
    @EnvironmentObject private var session: Session
    @State private var connections: [Connection] = []
    @State private var loaded = false
    @State private var message: String?
    @State private var also: String?
    @State private var revoking: Connection?
    /// The credential of this phone. It is not offered for revoke here: Settings pairs the phone again.
    @State private var myId: String?
    /// The agent and view keys by id, so a key's card opens its page, as it does in Keys.
    @State private var keys: [String: AgentKey] = [:]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let message { MessageLine(text: message, isError: true) }
                if let also { MessageLine(text: also) }
                if !loaded && message == nil { LoadingState() }
                if loaded && live.isEmpty { EmptyState(title: "Nothing connected.") }
                ForEach(live) { item in card(item) }
            }
            .padding(16)
        }
        .background(Theme.ground.ignoresSafeArea())
        .task { await load() }
        .refreshable { await load() }
        .confirmationDialog("Revoke \(revoking.map { Self.shownName($0) } ?? "this")?", isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } }), titleVisibility: .visible) {
            Button("Revoke", role: .destructive) {
                if let item = revoking { Task { await revoke(item.id) } }
                revoking = nil
            }
            Button("Cancel", role: .cancel) { revoking = nil }
        } message: {
            Text("It stops at once.")
        }
    }

    /// A revoked connection is history, and it is not listed.
    private var live: [Connection] { connections.filter { !$0.revoked } }

    private func card(_ item: Connection) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .center) {
                if let key = keys[item.id] {
                    NavigationLink {
                        AgentPageView(key: key)
                    } label: {
                        HStack(spacing: 8) {
                            heading(item)
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.stone)
                                .accessibilityHidden(true)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens what it can see and what it did")
                } else {
                    heading(item)
                }
                Spacer()
                if canRevoke(item) {
                    Button("Revoke") { revoking = item }.buttonStyle(TextButtonStyle(danger: true))
                }
            }
            ForEach(item.reads.prefix(3)) { read in
                Text("Read \(read.title ?? Words.type(read.type)) · \(ReviewText.shortDate(read.at))")
                    .font(Theme.small).foregroundStyle(Theme.graphite)
                    .lineLimit(1)
            }
            // Agent keys and view keys keep a read log of their own. A phone, a plugin, and a display do not.
            if !item.reads.isEmpty && (item.scopes.contains("agent") || item.scopes.contains("read")) && item.kind != "trmnl" && item.kind != "plugin" {
                NavigationLink("All reads") { ReadsView(principalId: item.id, name: Self.shownName(item)) }
                    .buttonStyle(TextButtonStyle())
            }
        }
        .card()
    }

    private func heading(_ item: Connection) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Self.shownName(item)).font(Theme.row).foregroundStyle(Theme.ink)
                if item.id == myId {
                    Text("This phone").font(Theme.small).foregroundStyle(Theme.tealDark)
                }
            }
            Text(line(item)).font(Theme.small).foregroundStyle(Theme.stone)
        }
    }

    /// The owner key runs the menu bar, and this phone is the one in your hand. Neither is revoked from here.
    private func canRevoke(_ item: Connection) -> Bool {
        item.revocable && item.id != myId && Self.kind(item) != "Owner key"
    }

    private func line(_ item: Connection) -> String {
        let used = item.lastAccess.map { "used \(ReviewText.shortDate($0))" } ?? "not used yet"
        return [Self.kind(item), Words.id(item.tierCap), used].joined(separator: " · ")
    }

    /// The server names a key "mcp" whether it is the owner key, an agent key, or an outside client.
    static func kind(_ item: Connection) -> String {
        switch item.kind {
        case "guest": return "Guest"
        case "device": return "Phone"
        case "view": return "View"
        case "trmnl": return "Display"
        case "plugin": return "Plugin"
        default:
            if item.scopes.contains("write") { return "Owner key" }
            if item.name.hasPrefix("external:") { return "Outside" }
            return "Agent"
        }
    }

    static func shownName(_ item: Connection) -> String {
        item.name.hasPrefix("external:") ? String(item.name.dropFirst("external:".count)) : item.name
    }

    private func load() async {
        do {
            connections = try await session.client().connections()
            myId = try? await session.client().me().credential.id
            // A failure here only takes away the links. The list itself still shows.
            if let list = try? await session.client().agentKeys() {
                keys = Dictionary(list.keys.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            }
            message = nil
        } catch {
            message = error.localizedDescription
        }
        loaded = true
    }

    private func revoke(_ id: String) async {
        do {
            let result = try await session.client().revokeConnection(id)
            await load()
            let names = (result.alsoRevoked ?? []).map(\.name)
            also = names.isEmpty ? nil : "Also revoked: \(names.joined(separator: ", "))."

        } catch {
            message = error.localizedDescription
        }
    }
}

struct JournalView: View {
    @EnvironmentObject private var session: Session
    let id: String
    @State private var entry: JournalEntry?
    @State private var message = "Not available."

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let entry {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(entry.name).font(Theme.heading)
                        Text("\(When.dayAndTime(entry.at)) · \(modelLabel(entry.model))").font(Theme.small).foregroundStyle(Theme.stone)
                        Text(entry.why).font(Theme.text).foregroundStyle(Theme.graphite)
                    }
                    .card()
                    VStack(alignment: .leading, spacing: 8) {
                        SmallLabel(text: "Read")
                        if entry.read.isEmpty { Text("Nothing to show.").font(Theme.small).foregroundStyle(Theme.stone) }
                        ForEach(entry.read) { item in
                            Text(item.title).font(Theme.text)
                        }
                    }
                    .card()
                    VStack(alignment: .leading, spacing: 8) {
                        SmallLabel(text: "Proposed")
                        if entry.proposed.isEmpty { Text("No proposal to show.").font(Theme.small).foregroundStyle(Theme.stone) }
                        ForEach(entry.proposed) { item in
                            Text(item.title).font(Theme.text)
                            if let reason = item.reason {
                                Text(reason).font(Theme.small).foregroundStyle(Theme.graphite)
                            }
                        }
                    }
                    .card()
                    if entry.hidden {
                        Text("Partly hidden.").font(Theme.small).foregroundStyle(Theme.stone)
                    }
                } else {
                    Text(message).font(Theme.text).foregroundStyle(Theme.graphite)
                }
            }
            .padding(16)
        }
        .navigationTitle("Journal")
        .navigationBarTitleDisplayMode(.inline)
        .background(Theme.ground.ignoresSafeArea())
        .task { await load() }
    }


    /// "fallback" reads as "Rules"; local runtimes keep a short name.
    private func modelLabel(_ model: String) -> String {
        let value = model.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if value == "fallback" || value == "hmn.fallback" || value.hasPrefix("fallback") { return "Rules" }
        if value == "local" { return "On this Mac" }
        if value == "cloud" { return "Cloud" }
        if value.hasPrefix("ollama:") { return String(model.split(separator: ":").last ?? Substring(model)) }
        return model
    }

    private func load() async {
        do { entry = try await session.client().journal(id) }
        catch { message = error.localizedDescription }
    }
}

/// The read log of one agent or app: each row it read and each search it made, the newest first.
struct ReadsView: View {
    @EnvironmentObject private var session: Session
    let principalId: String
    let name: String
    @State private var reads: [ClientRead] = []
    @State private var loaded = false
    @State private var message: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if !loaded && message == nil { LoadingState() }
                if loaded && reads.isEmpty { EmptyState(title: "Nothing read yet.") }
                if let message { MessageLine(text: message, isError: true) }
                if !reads.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(Array(reads.enumerated()), id: \.offset) { index, read in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(line(read)).font(Theme.row).lineLimit(2)
                                Text([ReviewText.shortDate(read.at), read.tier.map(Words.id)].compactMap { $0 }.joined(separator: " · "))
                                    .font(Theme.small).foregroundStyle(Theme.stone)
                            }
                            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                            .padding(.horizontal, Theme.Space.l)
                            if index < reads.count - 1 { Theme.hair.frame(height: 1).padding(.leading, Theme.Space.l) }
                        }
                    }
                    .card(padding: 0)
                }
            }
            .padding(16)
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
        .background(Theme.ground.ignoresSafeArea())
        .task { await load() }
        .refreshable { await load() }
    }

    /// "Read Book the dentist", or "Searched: dentist".
    private func line(_ read: ClientRead) -> String {
        switch read.action {
        case "read": return "Read \(read.title ?? read.type.map(Words.type) ?? "a row")"
        case "search": return "Searched: \(read.title ?? "")"
        default: return "\(Words.id(read.action)): \(read.title ?? "")"
        }
    }

    private func load() async {
        do {
            reads = try await session.client().accessReads(principalId)
            message = nil
        } catch { message = error.localizedDescription }
        loaded = true
    }
}
