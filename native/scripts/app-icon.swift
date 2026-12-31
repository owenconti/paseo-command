// Regenerate the Mac icon from the same vector mark as the page and title bar.
// Run "swift native/scripts/app-icon.swift" from the repository root.
import AppKit

let files = FileManager.default
let root = URL(fileURLWithPath: files.currentDirectoryPath)
let folder = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".iconset")
try files.createDirectory(at: folder, withIntermediateDirectories: true)
defer { try? files.removeItem(at: folder) }
let mark = NSImage(contentsOf: root.appendingPathComponent("web/src/brand/kite.svg"))!
let space = CGColorSpace(name: CGColorSpace.sRGB)!
func ink(_ r: Int, _ g: Int, _ b: Int) -> CGColor {
    CGColor(colorSpace: space, components: [CGFloat(r)/255, CGFloat(g)/255, CGFloat(b)/255, 1])!
}

for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = points * scale
        let gc = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0,
                           space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let factor = CGFloat(pixels) / 1024
        gc.scaleBy(x: factor, y: factor)
        let pad = points <= 32 ? 80.0 : 100.0
        let box = CGRect(x: pad, y: pad, width: 1024 - pad * 2, height: 1024 - pad * 2)
        let shell = CGPath(roundedRect: box, cornerWidth: 184, cornerHeight: 184, transform: nil)
        gc.saveGState()
        gc.addPath(shell)
        gc.setShadow(offset: CGSize(width: 0, height: -13 * factor), blur: 24 * factor,
                     color: CGColor(gray: 0, alpha: 0.24))
        gc.setFillColor(ink(30, 30, 34))
        gc.fillPath()
        gc.restoreGState()
        gc.addPath(shell)
        gc.clip()
        let shading = CGGradient(colorsSpace: space, colors: [ink(49, 51, 57), ink(18, 19, 24)] as CFArray, locations: [0, 1])!
        gc.drawLinearGradient(shading, start: CGPoint(x: 512, y: box.maxY), end: CGPoint(x: 512, y: box.minY), options: [])
        gc.addPath(shell)
        gc.setLineWidth(6)
        gc.setStrokeColor(CGColor(gray: 1, alpha: 0.17))
        gc.strokePath()
        let size: CGFloat = points <= 32 ? 678 : 626
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: gc, flipped: false)
        mark.draw(in: CGRect(x: 512 - size/2, y: 512 - size/2, width: size, height: size))
        NSGraphicsContext.restoreGraphicsState()
        let image = NSBitmapImageRep(cgImage: gc.makeImage()!)
        let suffix = scale == 1 ? "" : "@2x"
        try image.representation(using: .png, properties: [:])!.write(
            to: folder.appendingPathComponent("icon_\(points)x\(points)\(suffix).png"))
    }
}
let process = Process()
process.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
process.arguments = ["-c", "icns", "-o", root.appendingPathComponent("native/AppIcon.icns").path, folder.path]
try process.run()
process.waitUntilExit()
exit(process.terminationStatus)
