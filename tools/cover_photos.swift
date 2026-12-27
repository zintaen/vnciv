// Covers number plates and faces in the photos found for the models (data/interim/photoreal_3d/wikimedia_refs, local
// files, in no commit) with the Mac's own text and face finder, before the asset manager shows them. Nothing leaves the machine.
//   swift tools/cover_photos.swift        (from the repository; only photos that have no covered copy yet)
// It covers every text with two digits or more, every text the size of a plate that it is unsure of, and every face. It can
// miss one: look the copies through once (docs/MODEL_STANDARD.md).
import AppKit
import Vision

/// What the finder missed, seen by eye: x, y of the top left corner, width, height, in parts of the photo.
let byHand: [String: [CGRect]] = [
  "car_toyota_hilux": [CGRect(x: 0.75, y: 0.665, width: 0.125, height: 0.095), CGRect(x: 0.33, y: 0.33, width: 0.06, height: 0.1)], "car_toyota_innova": [CGRect(x: 0.8, y: 0.675, width: 0.11, height: 0.09)],
  "cart_pho": [CGRect(x: 0.28, y: 0.27, width: 0.11, height: 0.11)], "boat_xuong": [CGRect(x: 0.75, y: 0.26, width: 0.09, height: 0.11)],
]
/// Photos that do not show the model (a carpet, a map, a dish, the inside of a car): no copy, so the page shows none.
let wrong: Set<String> = ["truck_hino_300", "trike_xichlo", "trike_ba_gac", "car_vinfast_vf8", "bike_thong_nhat_new", "car_citroen_c4", "cat", "catba_langur", "delacour_langur", "hatinh_langur", "dog_black", "macaque", "horse_pack", "rs_douc",
  "pot_kumquat", "pot_plant", "pot_tall", "moto_parking_row", "stall_tea", "stall_bun", "stall_che", "stall_coffee", "stall_grill", "stall_steamer", "stall_tet_flowers", "boat_ghebau"]
let base = URL(fileURLWithPath: "data/interim/photoreal_3d"), from = base.appendingPathComponent("wikimedia_refs"), to = base.appendingPathComponent("wikimedia_covered"), fm = FileManager.default
let photos = (fm.enumerator(at: from, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? []).filter { ["jpg", "jpeg", "png", "webp"].contains($0.pathExtension.lowercased()) && !$0.lastPathComponent.contains("__") && !wrong.contains($0.deletingPathExtension().lastPathComponent) }.sorted { $0.path < $1.path }
var made = 0, covers = 0
for p in photos {
  let out = to.appendingPathComponent(p.deletingLastPathComponent().lastPathComponent).appendingPathComponent(p.deletingPathExtension().lastPathComponent + ".jpg")
  if fm.fileExists(atPath: out.path) { continue }
  guard let src = CGImageSourceCreateWithURL(p as CFURL, nil), let im = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("unreadable:", p.lastPathComponent); continue }
  let w = CGFloat(im.width), h = CGFloat(im.height); var R: [CGRect] = [], ok = true
  // the whole photo, then its quarters (overlapping), where a small plate is twice as large
  for q in [CGRect(x: 0, y: 0, width: 1, height: 1)] + [0, 0.4].flatMap({ x in [0, 0.4].map { y in CGRect(x: x, y: y, width: 0.6, height: 0.6) } }) {
    guard let cut = im.cropping(to: CGRect(x: q.minX * w, y: (1 - q.maxY) * h, width: q.width * w, height: q.height * h)) else { continue }
    let text = VNRecognizeTextRequest(), face = VNDetectFaceRectanglesRequest(); text.recognitionLevel = .accurate; text.usesLanguageCorrection = false; text.minimumTextHeight = 0
    do { try VNImageRequestHandler(cgImage: cut).perform([text, face]) } catch { ok = false; continue }
    let words = (text.results ?? []).filter { t in let c = t.topCandidates(1).first; return (c?.string.filter(\.isNumber).count ?? 0) >= 2 || (c?.confidence ?? 0) < 0.5 }.map(\.boundingBox)
    for b in words + (face.results ?? []).map(\.boundingBox) { R.append(CGRect(x: (q.minX + b.minX * q.width) * w, y: (q.minY + b.minY * q.height) * h, width: b.width * q.width * w, height: b.height * q.height * h).insetBy(dx: -b.width * q.width * w * 0.12 - 2, dy: -b.height * q.height * h * 0.25 - 2)) }
  }
  for r in byHand[p.deletingPathExtension().lastPathComponent] ?? [] { R.append(CGRect(x: r.minX * w, y: (1 - r.maxY) * h, width: r.width * w, height: r.height * h)) }
  guard ok, let g = CGContext(data: nil, width: im.width, height: im.height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { print("not gone through:", p.lastPathComponent); continue }
  g.draw(im, in: CGRect(x: 0, y: 0, width: w, height: h)); g.setFillColor(gray: 0.55, alpha: 1)
  for r in R { g.addPath(CGPath(roundedRect: r, cornerWidth: min(r.width, r.height) * 0.15, cornerHeight: min(r.width, r.height) * 0.15, transform: nil)); g.fillPath() }
  try! fm.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
  try! NSBitmapImageRep(cgImage: g.makeImage()!).representation(using: .jpeg, properties: [.compressionFactor: 0.88])!.write(to: out)
  made += 1; covers += R.count
}
print("\(photos.count) photos, \(made) covered copies made, \(covers) places covered")
