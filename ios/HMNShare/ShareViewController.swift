import UIKit
import UniformTypeIdentifiers

@objc(ShareViewController)
public final class ShareViewController: UIViewController {
    override public func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { await capture() }
    }

    private func capture() async {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        var text: [String] = []
        var attachments: [PendingFile] = []
        for item in items {
            for provider in item.attachments ?? [] {
                if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    if let file = await loadImage(provider) {
                        attachments.append(file)
                    } else {
                        attachments.append(PendingFile(kind: "photo", name: "photo.jpg", contentType: "image/jpeg", dataBase64: nil))
                    }
                } else if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                    if let url = await load(provider, UTType.fileURL.identifier) as? URL {
                        let accessed = url.startAccessingSecurityScopedResource()
                        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                        if let data = try? Data(contentsOf: url) {
                            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                            attachments.append(InboxQueue.encodeFileData(data, name: url.lastPathComponent, contentType: type))
                        } else {
                            attachments.append(PendingFile(kind: "file", name: url.lastPathComponent, contentType: "file", dataBase64: nil))
                        }
                        if text.isEmpty { text.append(url.lastPathComponent) }
                    }
                } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    if let value = await load(provider, UTType.plainText.identifier) as? String { text.append(value) }
                } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    if let url = await load(provider, UTType.url.identifier) as? URL { text.append(url.absoluteString) }
                }
            }
        }
        let body = text.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        if !body.isEmpty || !attachments.isEmpty {
            InboxQueue.enqueue(text: body, source: "share", privateNote: false, attachments: attachments)
        } else {
            InboxQueue.requestOpen()
        }
        extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
    }

    private func loadImage(_ provider: NSItemProvider) async -> PendingFile? {
        if let data = await loadData(provider, UTType.image.identifier) {
            return InboxQueue.encodeImageData(data)
        }
        if let image = await load(provider, UTType.image.identifier) as? UIImage, let data = image.jpegData(compressionQuality: 0.7) {
            return InboxQueue.encodeImageData(data)
        }
        if let url = await load(provider, UTType.image.identifier) as? URL, let data = try? Data(contentsOf: url) {
            return InboxQueue.encodeImageData(data, name: url.lastPathComponent)
        }
        return nil
    }

    private func load(_ provider: NSItemProvider, _ type: String) async -> NSSecureCoding? {
        await withCheckedContinuation { continuation in
            provider.loadItem(forTypeIdentifier: type, options: nil) { item, _ in
                continuation.resume(returning: item)
            }
        }
    }

    private func loadData(_ provider: NSItemProvider, _ type: String) async -> Data? {
        await withCheckedContinuation { continuation in
            provider.loadDataRepresentation(forTypeIdentifier: type) { data, _ in
                continuation.resume(returning: data)
            }
        }
    }
}
