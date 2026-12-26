import ExpoModulesCore
import MediaPlayer
import AVFoundation
import UIKit
import ImageIO

/// A media-command bridge, not an audio engine. The JS reader controller is
/// the only authority for sentence playback, pending turns and safety caps.
public final class ReaderMediaModule: Module {
  private var owner: String?
  private var registered: [(MPRemoteCommand, Any)] = []
  private var previousEnabled: [(MPRemoteCommand, Bool)] = []
  private var observers: [NSObjectProtocol] = []
  private var metadata: [String: Any] = [:]
  private var cachedTitle = ""
  private var cachedCover: String?
  private let marker = MPNowPlayingInfoPropertyExternalContentIdentifier

  public func definition() -> ModuleDefinition {
    Name("ReaderMedia")
    Events("onCommand")
    AsyncFunction("acquire") { (token: String, title: String, cover: String?, playing: Bool) in
      self.acquire(token, title: title, cover: cover, playing: playing)
    }.runOnQueue(.main)
    AsyncFunction("update") { (token: String, title: String, cover: String?, playing: Bool) in
      guard self.owner == token else { return }
      self.publish(token, title: title, cover: cover, playing: playing)
    }.runOnQueue(.main)
    AsyncFunction("release") { (token: String) in
      self.release(token)
    }.runOnQueue(.main)
    OnDestroy {
      DispatchQueue.main.async {
        if let token = self.owner { self.release(token) }
      }
    }
  }

  private func acquire(_ token: String, title: String, cover: String?, playing: Bool) {
    if let existing = owner, existing != token { release(existing) }
    if owner == token {
      publish(token, title: title, cover: cover, playing: playing)
      return
    }
    owner = token
    let center = MPRemoteCommandCenter.shared()
    let commands: [(MPRemoteCommand, String)] = [
      (center.playCommand, "play"), (center.pauseCommand, "pause"),
      (center.togglePlayPauseCommand, "toggle"), (center.previousTrackCommand, "previous"),
      (center.nextTrackCommand, "next"), (center.stopCommand, "stop")
    ]
    for (command, action) in commands {
      previousEnabled.append((command, command.isEnabled))
      command.isEnabled = true
      let target = command.addTarget { [weak self] _ in
        DispatchQueue.main.async {
          self?.emit(token, action)
        }
        return .success
      }
      registered.append((command, target))
    }
    // No per-utterance position/duration and no fixed seconds seek: previous/
    // next are always controller sentence actions, never MP3 seeks.
    for command in [center.changePlaybackPositionCommand, center.skipBackwardCommand, center.skipForwardCommand] {
      previousEnabled.append((command, command.isEnabled))
      command.isEnabled = false
    }
    let notifications = NotificationCenter.default
    observers.append(notifications.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
      guard
        let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
        type == AVAudioSession.InterruptionType.began.rawValue
      else { return }
      self?.interrupt(token)
    })
    observers.append(notifications.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
      guard
        let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
        reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue
      else { return }
      self?.interrupt(token)
    })
    publish(token, title: title, cover: cover, playing: playing)
  }

  private func emit(_ token: String, _ action: String) {
    guard owner == token else { return }
    sendEvent("onCommand", ["token": token, "action": action])
  }

  private func interrupt(_ token: String) {
    guard owner == token else { return }
    emit(token, "interrupt")
    release(token)
  }

  private func publish(_ token: String, title: String, cover: String?, playing: Bool) {
    guard owner == token else { return }
    if cachedTitle != title || cachedCover != cover || metadata.isEmpty {
      cachedTitle = title
      cachedCover = cover
      metadata = [
        MPMediaItemPropertyTitle: title,
        MPMediaItemPropertyArtist: "Language Player",
        marker: token
      ]
      // Only an already-local app sandbox file, never a remote URL or an
      // unbounded decoded image, may become artwork.
      if let uri = cover, let image = localCover(uri) {
        metadata[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
      }
    }
    metadata[MPNowPlayingInfoPropertyPlaybackRate] = playing ? 1.0 : 0.0
    MPNowPlayingInfoCenter.default().nowPlayingInfo = metadata
  }

  private func localCover(_ uri: String) -> UIImage? {
    guard let url = URL(string: uri), url.isFileURL else { return nil }
    let path = url.standardizedFileURL.resolvingSymlinksInPath().path
    let home = URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path
    guard path.hasPrefix(home + "/"),
          let attributes = try? FileManager.default.attributesOfItem(atPath: path),
          let size = attributes[.size] as? NSNumber, size.intValue <= 8 * 1024 * 1024,
          let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 512,
            kCGImageSourceCreateThumbnailWithTransform: true
          ] as CFDictionary)
    else { return nil }
    return UIImage(cgImage: thumbnail)
  }

  private func release(_ token: String) {
    guard owner == token else { return }
    owner = nil
    let nowPlaying = MPNowPlayingInfoCenter.default()
    let ownsMetadata = nowPlaying.nowPlayingInfo == nil || nowPlaying.nowPlayingInfo?[marker] as? String == token
    for (command, target) in registered { command.removeTarget(target) }
    registered.removeAll()
    if ownsMetadata {
      // Never clear metadata or change command availability belonging to a
      // different player that has already taken over inside the application.
      nowPlaying.nowPlayingInfo = nil
      for (command, enabled) in previousEnabled { command.isEnabled = enabled }
    }
    previousEnabled.removeAll()
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
    observers.removeAll()
    metadata.removeAll()
    cachedTitle = ""
    cachedCover = nil
  }
}
