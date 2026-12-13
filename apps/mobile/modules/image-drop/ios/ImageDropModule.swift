import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

public final class ImageDropModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ImageDrop")
    View(ImageDropView.self) {
      Events("onHoverChange", "onImages")
    }
  }
}

final class ImageDropView: ExpoView, UIDropInteractionDelegate {
  let onHoverChange = EventDispatcher()
  let onImages = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIDropInteraction(delegate: self))
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.hasItemsConforming(toTypeIdentifiers: [UTType.image.identifier])
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    UIDropProposal(operation: .copy)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnter session: UIDropSession) {
    onHoverChange(["active": true])
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) {
    onHoverChange(["active": false])
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) {
    onHoverChange(["active": false])
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    let providers = session.items.map(\.itemProvider)
    Task { @MainActor in
      var images = [[String: String]]()
      // Keep the user's ordering and bound memory for large Photos selections.
      for provider in providers {
        if let image = await copyImage(provider) { images.append(image) }
      }
      if window == nil {
        for image in images {
          if let path = image["uri"], let url = URL(string: path) {
            try? FileManager.default.removeItem(at: url)
          }
        }
        return
      }
      onImages(["images": images, "failed": providers.count - images.count])
    }
  }

  private func copyImage(_ provider: NSItemProvider) async -> [String: String]? {
    guard let type = provider.registeredTypeIdentifiers.compactMap({ UTType($0) })
      .first(where: { $0.conforms(to: .image) && $0.preferredMIMEType != nil }) else { return nil }
    let name = provider.suggestedName
    return await withCheckedContinuation { continuation in
      provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { source, _ in
        // The provider invalidates its URL as soon as this callback returns.
        guard let source else { continuation.resume(returning: nil); return }
        let target = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(UUID().uuidString)
          .appendingPathExtension(source.pathExtension)
        do {
          try FileManager.default.copyItem(at: source, to: target)
          continuation.resume(returning: [
            "uri": target.absoluteString, "fileName": name ?? source.lastPathComponent,
            "mimeType": type.preferredMIMEType!
          ])
        } catch {
          continuation.resume(returning: nil)
        }
      }
    }
  }
}
