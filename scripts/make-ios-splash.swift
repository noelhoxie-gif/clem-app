// Renders Clem's launch image: cream background, "Clem" in Georgia Italic, centred.
// Usage: swift scripts/make-ios-splash.swift <output.png>
import AppKit

let size = 2732
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "splash.png"

let cream = NSColor(srgbRed: 0xF2 / 255.0, green: 0xED / 255.0, blue: 0xE6 / 255.0, alpha: 1)
let ink = NSColor(srgbRed: 0x1F / 255.0, green: 0x1B / 255.0, blue: 0x18 / 255.0, alpha: 1)

guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
    bytesPerRow: 0, bitsPerPixel: 0)
else { fatalError("bitmap") }
rep.size = NSSize(width: size, height: size)

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
cream.setFill()
NSRect(x: 0, y: 0, width: size, height: size).fill()

let font = NSFont(name: "Georgia-Italic", size: 360) ?? NSFont.systemFont(ofSize: 360)
let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: ink, .kern: 8]
let text = NSAttributedString(string: "Clem", attributes: attrs)
let box = text.size()
text.draw(at: NSPoint(x: (CGFloat(size) - box.width) / 2, y: (CGFloat(size) - box.height) / 2))
NSGraphicsContext.restoreGraphicsState()

guard let png = rep.representation(using: .png, properties: [:]) else { fatalError("png") }
try png.write(to: URL(fileURLWithPath: out))
print("wrote \(out)")
