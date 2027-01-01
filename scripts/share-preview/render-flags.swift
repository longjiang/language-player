import AppKit
// Offline only. Input is the shared flagEmoji mapping, never request data.
let flags = try JSONDecoder().decode([String:String].self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let font = NSFont(name:"AppleColorEmoji",size:92) else { fatalError("Apple Color Emoji unavailable") }
for (name,flag) in flags {
 let size = NSSize(width:160,height:120)
 let image = NSImage(size:size)
 image.lockFocus()
 NSColor.clear.set(); NSBezierPath(rect:NSRect(origin:.zero,size:size)).fill()
 let string = NSAttributedString(string:flag,attributes:[.font:font])
 let bounds = string.size()
 string.draw(at:NSPoint(x:(size.width-bounds.width)/2,y:(size.height-bounds.height)/2))
 image.unlockFocus()
 let rep=NSBitmapImageRep(data:image.tiffRepresentation!)!
 try rep.representation(using:.png,properties:[:])!.write(to:output.appendingPathComponent(name+".png"))
}
