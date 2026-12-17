import SwiftUI
import PhotosUI

struct CaptureView: View {
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var tier = "personal"
    @State private var items: [InboxItem] = []
    @State private var suggestions: [String] = []
    @State private var message: String?
    @State private var saved: String?
    /// True while a save runs, so that a second tap does not save the text twice.
    @State private var saving = false
    @State private var deleting: InboxItem?
    @FocusState private var typing: Bool
    @State private var openId: String?
    @State private var pendingPhotos: [PendingFile] = []
    @State private var photoItem: PhotosPickerItem?
    @State private var retag = ""
    @State private var fileQuery = ""
    @State private var fileHits: [Entity] = []

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    TextField(hint: "A thought, a task, a link. Tag with #.", text: $text, axis: .vertical)
                        .lineLimit(3...6)
                        .textFieldStyle(FieldStyle())
                        .focused($typing)
                        .onChange(of: text) { _, value in Task { await complete(value) } }
                    if !suggestions.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(suggestions, id: \.self) { tag in
                                    Button("#\(tag)") { apply(tag) }
                                        .buttonStyle(ChipButtonStyle())
                                }
                            }
                        }
                    }
                    HStack(spacing: 8) {
                        tierButton("Household", "household")
                        tierButton("Personal", "personal")
                        tierButton("Private", "private")
                    }
                    PhotosPicker(selection: $photoItem, matching: .images, photoLibrary: .shared()) {
                        Label(
                            pendingPhotos.isEmpty
                                ? "Add a photo or receipt"
                                : "\(pendingPhotos.count) photo\(pendingPhotos.count == 1 ? "" : "s") attached",
                            systemImage: "photo"
                        )
                        .font(Theme.small)
                        .foregroundStyle(Theme.ink)
                    }
                    .onChange(of: photoItem) { _, item in
                        Task { await attach(item) }
                    }
                    Button(saving ? "Saving" : "Save") { Task { await save() } }
                        .buttonStyle(PillButtonStyle())
                        .disabled(saving || (text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && pendingPhotos.isEmpty))
                    if let saved { MessageLine(text: saved) }
                    if let message { MessageLine(text: message, isError: true) }
                    SmallLabel(text: items.isEmpty ? "Inbox · empty" : "Inbox · \(items.count)")
                        .padding(.top, 10)
                        .padding(.horizontal, 4)
                    ForEach(items) { item in
                        row(item)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 16)
            }
            .background(Theme.ground)
            .navigationTitle("Capture")
            .background(Theme.ground.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
            .task {
                typing = true
                await reload()
            }
            .confirmationDialog("Delete this note?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    if let item = deleting { Task { await act(item, "delete") } }
                }
            }
        }
    }

    private func row(_ item: InboxItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(item.body?.isEmpty == false ? item.body! : "Untitled")
                .font(Theme.row)
                .foregroundStyle(Theme.ink)
            Text(subtitle(item))
                .font(Theme.small)
                .foregroundStyle(Theme.stone)
            if openId == item.id {
                SmallLabel(text: "Make it a")
                HStack(spacing: 6) {
                    Button("Task") { Task { await make(item, "task") } }.buttonStyle(ChipButtonStyle())
                    Button("Note") { Task { await make(item, "note") } }.buttonStyle(ChipButtonStyle())
                    Button("Person") { Task { await make(item, "person") } }.buttonStyle(ChipButtonStyle())
                    Button("Trip") { Task { await make(item, "trip") } }.buttonStyle(ChipButtonStyle())
                }
                SmallLabel(text: "Or keep it as a note about")
                TextField(hint: "Find a person, a project, a thing", text: $fileQuery)
                    .textFieldStyle(FieldStyle())
                    .onChange(of: fileQuery) { _, value in Task { await lookUp(value) } }
                ForEach(fileHits) { hit in
                    Button { Task { await file(item, to: hit.id) } } label: {
                        HStack {
                            Text(hit.title).font(Theme.row).foregroundStyle(Theme.ink)
                            Spacer()
                            Text(Words.type(hit.type)).font(Theme.small).foregroundStyle(Theme.stone)
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                TextField(hint: "Change the #tags", text: $retag, axis: .vertical)
                    .textFieldStyle(FieldStyle())
                HStack(spacing: 20) {
                    Button("Save tags") { Task { await retag(item) } }
                    if item.suggestion != nil {
                        Button("Accept") { Task { await act(item, "accept") } }
                    }
                    Button("Archive") { Task { await act(item, "archive") } }
                    Spacer()
                    Button("Delete") { deleting = item }
                        .buttonStyle(TextButtonStyle(danger: true))
                }
                .buttonStyle(TextButtonStyle())
            }
        }
        .card()
        .contentShape(Rectangle())
        .onTapGesture {
            openId = openId == item.id ? nil : item.id
            let tags = (item.tags ?? []).map { "#\($0)" }.joined(separator: " ")
            retag = [item.body ?? "", tags].filter { !$0.isEmpty }.joined(separator: " ")
            fileQuery = ""
            fileHits = []
        }
        .accessibilityAddTraits(.isButton)
    }

    private func subtitle(_ item: InboxItem) -> String {
        var parts: [String] = []
        if let label = item.suggestion?.label { parts.append(label) }
        else {
            let tags = item.tags ?? []
            if tags.isEmpty { parts.append("Waiting") }
            else { parts.append(tags.map { "#\($0)" }.joined(separator: " ")) }
        }
        if let files = item.attachments, !files.isEmpty {
            let named = files.compactMap(\.name).filter { !$0.isEmpty }
            if named.count == 1 { parts.append(named[0]) }
            else if !named.isEmpty { parts.append("\(named.count) attachments") }
            else { parts.append("Attachment") }
        }
        return parts.joined(separator: " · ")
    }

        private func tierButton(_ title: String, _ value: String) -> some View {
        Button {
            tier = value
        } label: {
            Text(title)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .allowsTightening(true)
        }
        .buttonStyle(ChipButtonStyle(selected: tier == value))
        .accessibilityAddTraits(tier == value ? [.isSelected] : [])
    }

    private func apply(_ tag: String) {
        guard let range = text.range(of: "#[a-z0-9/_-]*$", options: .regularExpression) else {
            text += text.hasSuffix(" ") || text.isEmpty ? "#\(tag) " : " #\(tag) "
            return
        }
        text.replaceSubrange(range, with: "#\(tag) ")
    }

    private func complete(_ value: String) async {
        guard let range = value.range(of: "#([a-z0-9/_-]*)$", options: .regularExpression) else {
            suggestions = []
            return
        }
        let token = String(value[range]).dropFirst()
        suggestions = (try? await session.client().inboxTags(String(token))) ?? []
    }

    private func reload() async {
        items = (try? await session.client().inboxItems()) ?? []
    }

    private func save() async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (!trimmed.isEmpty || !pendingPhotos.isEmpty), !saving else { return }
        saving = true
        defer { saving = false }
        let attachments: [[String: String]] = pendingPhotos.map { file in
            var row = ["kind": file.kind, "name": file.name, "content_type": file.contentType]
            if let data = file.dataBase64, !data.isEmpty { row["data_base64"] = data }
            return row
        }
        do {
            _ = try await session.client().captureInbox(
                text: trimmed.isEmpty ? "Photo" : trimmed,
                source: "app",
                tier: tier,
                attachments: attachments
            )
            text = ""
            pendingPhotos = []
            photoItem = nil
            tier = "personal"
            message = nil
            saved = "Saved to the inbox."
            await reload()
        } catch let error as HMNError where error.isUnreachable || error == .fault {
            // Your HMN did not take it now. The phone keeps it, and sends it when your HMN answers.
            InboxQueue.enqueue(text: trimmed, source: "app", privateNote: false, tier: tier, attachments: pendingPhotos)
            text = ""
            pendingPhotos = []
            photoItem = nil
            tier = "personal"
            message = nil
            saved = "Kept on this phone. It goes to the inbox when your HMN answers."
            session.noteReach(error)
        } catch {
            message = error.localizedDescription
        }
    }

    private func attach(_ item: PhotosPickerItem?) async {
        guard let item else { return }
        do {
            if let photo = try await item.loadTransferable(type: PhotoData.self),
               let file = InboxQueue.encodeImageData(photo.data) {
                pendingPhotos.append(file)
                message = nil
            } else {
                message = "That photo could not be attached."
            }
        } catch {
            message = error.localizedDescription
        }
        photoItem = nil
    }

    private func act(_ item: InboxItem, _ action: String) async {
        do {
            _ = try await session.client().processInbox(item.id, action: action)
            openId = nil
            deleting = nil
            await reload()
        } catch {
            message = error.localizedDescription
        }
    }

    private func retag(_ item: InboxItem) async {
        do {
            _ = try await session.client().processInbox(item.id, action: "retag", text: retag)
            openId = nil
            await reload()
        } catch {
            message = error.localizedDescription
        }
    }

    private func lookUp(_ query: String) async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else { fileHits = []; return }
        fileHits = Array(((try? await session.client().search(trimmed)) ?? []).prefix(4))
    }

    /// The capture becomes a task, a note, or a person, with no tag to type first.
    private func make(_ item: InboxItem, _ route: String) async {
        do {
            _ = try await session.client().processInbox(item.id, action: "accept", route: route)
            openId = nil
            message = nil
            saved = route == "person" ? "Added to People." : route == "note" ? "Kept as a note." : "Now a task."
            await reload()
            await session.refreshToday()
        } catch {
            message = error.localizedDescription
        }
    }

    private func file(_ item: InboxItem, to entityId: String) async {
        do {
            _ = try await session.client().processInbox(item.id, action: "file", entityId: entityId)
            openId = nil
            await reload()
        } catch {
            message = error.localizedDescription
        }
    }
}
