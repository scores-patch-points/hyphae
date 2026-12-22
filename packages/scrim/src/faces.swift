// faces <image> -> JSON [{box:[x,y,w,h] (px, top-left), sig:[...], yaw, roll, pitch}] . On-device Apple Vision; nothing leaves the Mac.
import Foundation; import Vision; import CoreImage
let path = CommandLine.arguments[1]
guard let ci = CIImage(contentsOf: URL(fileURLWithPath: path)) else { print("[]"); exit(0) }
let W = ci.extent.width, H = ci.extent.height
let req = VNDetectFaceLandmarksRequest(); req.revision = VNDetectFaceLandmarksRequestRevision3
try VNImageRequestHandler(ciImage: ci).perform([req])
func pts(_ r: VNFaceLandmarkRegion2D?, _ bb: CGRect) -> [CGPoint] { (r?.normalizedPoints ?? []).map { CGPoint(x: $0.x * bb.width, y: $0.y * bb.height) } }
func mean(_ p: [CGPoint]) -> CGPoint { CGPoint(x: p.map{$0.x}.reduce(0,+)/CGFloat(max(p.count,1)), y: p.map{$0.y}.reduce(0,+)/CGFloat(max(p.count,1))) }
var out: [[String: Any]] = []
for f in (req.results ?? []) {
  guard let L = f.landmarks else { continue }
  let bb = f.boundingBox.applying(CGAffineTransform(scaleX: W, y: H))   // landmarks are normalized to the box
  let le = mean(pts(L.leftEye, bb)), re = mean(pts(L.rightEye, bb)), nose = pts(L.nose, bb), lips = pts(L.outerLips, bb), brow = pts(L.leftEyebrow, bb) + pts(L.rightEyebrow, bb), contour = pts(L.faceContour, bb)
  guard !contour.isEmpty, !nose.isEmpty, !lips.isEmpty else { continue }
  let ipd = hypot(le.x - re.x, le.y - re.y); if ipd < 1 { continue }
  // pose/scale-normalised geometry: rotate eyes level, scale by inter-pupil distance, then ratios between landmark groups
  let ang = -atan2(re.y - le.y, re.x - le.x), c = cos(ang), s = sin(ang), mid = CGPoint(x: (le.x+re.x)/2, y: (le.y+re.y)/2)
  func n(_ p: CGPoint) -> CGPoint { let dx = p.x-mid.x, dy = p.y-mid.y; return CGPoint(x: (dx*c - dy*s)/ipd, y: (dx*s + dy*c)/ipd) }
  let nn = mean(nose.map(n)), ll = mean(lips.map(n)), bw = mean(brow.map(n))
  let cx = contour.map(n); let jw = (cx.map{$0.x}.max()! - cx.map{$0.x}.min()!), jh = (cx.map{$0.y}.max()! - cx.map{$0.y}.min()!)
  let lw = (lips.map(n).map{$0.x}.max()! - lips.map(n).map{$0.x}.min()!)
  let sig: [Double] = [nn.y, ll.y, bw.y, jw, jh, lw, nn.y/ll.y.magnitude.clamped(0.01)].map { Double($0) }
  out.append(["box": [Int(bb.minX), Int(H - bb.maxY), Int(bb.width), Int(bb.height)], "sig": sig, "yaw": f.yaw?.doubleValue ?? 0, "roll": f.roll?.doubleValue ?? 0, "pitch": f.pitch?.doubleValue ?? 0])
}
extension CGFloat { func clamped(_ m: CGFloat) -> CGFloat { Swift.max(self, m) } }
print(String(data: try JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
