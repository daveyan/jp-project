#!/usr/bin/env swift
// Generates icons/icon.svg (glyphs converted to vector paths) and raster PNG icons
// using native macOS CoreText + CoreGraphics (zero external dependencies).
//
// Usage: swift tools/gen_icons.swift

import Foundation
import CoreText
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let iconsDir = root.appendingPathComponent("icons")
try FileManager.default.createDirectory(at: iconsDir, withIntermediateDirectories: true)

func makeGlyphPath(text: String, fontName: String, fontSize: CGFloat, tracking: CGFloat) -> CGPath {
    let font = CTFontCreateWithName(fontName as CFString, fontSize, nil)
    let attrs: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTKernAttributeName as String): tracking
    ]
    let attrStr = NSAttributedString(string: text, attributes: attrs)
    let line = CTLineCreateWithAttributedString(attrStr)
    let runs = CTLineGetGlyphRuns(line) as! [CTRun]

    let combined = CGMutablePath()
    for run in runs {
        let count = CTRunGetGlyphCount(run)
        var glyphs = [CGGlyph](repeating: 0, count: count)
        var positions = [CGPoint](repeating: .zero, count: count)
        CTRunGetGlyphs(run, CFRangeMake(0, 0), &glyphs)
        CTRunGetPositions(run, CFRangeMake(0, 0), &positions)
        let runFont = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName as String] as! CTFont

        for i in 0..<count {
            if let gPath = CTFontCreatePathForGlyph(runFont, glyphs[i], nil) {
                let t = CGAffineTransform(translationX: positions[i].x, y: positions[i].y)
                combined.addPath(gPath, transform: t)
            }
        }
    }
    return combined
}

func svgPathData(from cgPath: CGPath) -> String {
    var cmds: [String] = []
    func fmt(_ v: CGFloat) -> String { String(format: "%.1f", Double(v)) }

    cgPath.applyWithBlock { ptr in
        let el = ptr.pointee
        switch el.type {
        case .moveToPoint:
            let p = el.points[0]
            cmds.append("M\(fmt(p.x)) \(fmt(p.y))")
        case .addLineToPoint:
            let p = el.points[0]
            cmds.append("L\(fmt(p.x)) \(fmt(p.y))")
        case .addQuadCurveToPoint:
            let c = el.points[0], p = el.points[1]
            cmds.append("Q\(fmt(c.x)) \(fmt(c.y)) \(fmt(p.x)) \(fmt(p.y))")
        case .addCurveToPoint:
            let c1 = el.points[0], c2 = el.points[1], p = el.points[2]
            cmds.append("C\(fmt(c1.x)) \(fmt(c1.y)) \(fmt(c2.x)) \(fmt(c2.y)) \(fmt(p.x)) \(fmt(p.y))")
        case .closeSubpath:
            cmds.append("Z")
        @unknown default:
            break
        }
    }
    return cmds.joined(separator: " ")
}

func centeredPath(raw: CGPath, canvasSize: CGFloat, targetWidthRatio: CGFloat, flipY: Bool) -> CGPath {
    let bb = raw.boundingBoxOfPath
    let scale = (canvasSize * targetWidthRatio) / bb.width
    var t = CGAffineTransform.identity
    // Translate to canvas center, optionally flipping Y for SVG (top-down) vs CoreGraphics (bottom-up)
    t = t.translatedBy(x: canvasSize / 2.0, y: canvasSize / 2.0)
    t = t.scaledBy(x: scale, y: flipY ? -scale : scale)
    t = t.translatedBy(x: -bb.midX, y: -bb.midY)
    return raw.copy(using: &t)!
}

func renderPNG(size: Int, roundedCornerRatio: CGFloat?, glyphWidthRatio: CGFloat, rawGlyphs: CGPath, outURL: URL) throws {
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        throw NSError(domain: "gen_icons", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to create CGContext"])
    }

    let s = CGFloat(size)
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    // Vermilion seal color #c84b31
    ctx.setFillColor(red: 200.0 / 255.0, green: 75.0 / 255.0, blue: 49.0 / 255.0, alpha: 1.0)
    if let rRatio = roundedCornerRatio {
        let r = s * rRatio
        let bgPath = CGPath(roundedRect: CGRect(x: 0, y: 0, width: s, height: s), cornerWidth: r, cornerHeight: r, transform: nil)
        ctx.addPath(bgPath)
        ctx.fillPath()
    } else {
        ctx.fill(CGRect(x: 0, y: 0, width: s, height: s))
    }

    // Subtle inner hanko seal border (stays comfortably inside safe zone)
    let inset = roundedCornerRatio != nil ? s * 0.085 : s * 0.145
    let innerRect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let innerR = innerRect.width * 0.18
    let borderPath = CGPath(roundedRect: innerRect, cornerWidth: innerR, cornerHeight: innerR, transform: nil)
    ctx.setStrokeColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 0.28)
    ctx.setLineWidth(max(2.0, s * 0.014))
    ctx.addPath(borderPath)
    ctx.strokePath()

    // Crisp white ぺら glyph paths
    let glyphs = centeredPath(raw: rawGlyphs, canvasSize: s, targetWidthRatio: glyphWidthRatio, flipY: false)
    ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
    ctx.addPath(glyphs)
    ctx.fillPath()

    guard let cgImage = ctx.makeImage(),
          let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw NSError(domain: "gen_icons", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to write PNG"])
    }
    CGImageDestinationAddImage(dest, cgImage, nil)
    CGImageDestinationFinalize(dest)
}

// Extract ぺら from Hiragino Mincho ProN W6 (fallback to W3 if needed)
let rawGlyphs = makeGlyphPath(text: "ぺら", fontName: "HiraMinProN-W6", fontSize: 200, tracking: -10)

// 1. Write icons/icon.svg (512x512 viewBox, zero font dependencies)
let svgGlyphs = centeredPath(raw: rawGlyphs, canvasSize: 512, targetWidthRatio: 0.68, flipY: true)
let pathD = svgPathData(from: svgGlyphs)
let svg = """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="PeraPera">
  <rect width="512" height="512" rx="112" fill="#c84b31"/>
  <rect x="44" y="44" width="424" height="424" rx="76" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="7"/>
  <path d="\(pathD)" fill="#ffffff"/>
</svg>
"""
try (svg + "\n").write(to: iconsDir.appendingPathComponent("icon.svg"), atomically: true, encoding: .utf8)

// 2. Rasterize required PNGs
try renderPNG(size: 192, roundedCornerRatio: 0.22, glyphWidthRatio: 0.68, rawGlyphs: rawGlyphs, outURL: iconsDir.appendingPathComponent("icon-192.png"))
try renderPNG(size: 512, roundedCornerRatio: 0.22, glyphWidthRatio: 0.68, rawGlyphs: rawGlyphs, outURL: iconsDir.appendingPathComponent("icon-512.png"))
// Maskable: full-bleed background, artwork safely inside central 80% safe zone (58% glyph width + inner border)
try renderPNG(size: 512, roundedCornerRatio: nil, glyphWidthRatio: 0.56, rawGlyphs: rawGlyphs, outURL: iconsDir.appendingPathComponent("icon-maskable-512.png"))
// iOS apple-touch-icon: opaque full-bleed background (iOS adds its own mask)
try renderPNG(size: 180, roundedCornerRatio: nil, glyphWidthRatio: 0.64, rawGlyphs: rawGlyphs, outURL: iconsDir.appendingPathComponent("apple-touch-icon.png"))

print("Generated icons/icon.svg and 4 PNG icons.")
