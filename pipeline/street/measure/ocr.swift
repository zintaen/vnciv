// text on pictures with the reader built into macOS (Vision, local, free): paths on stdin -> one JSON line a picture: {f, t:[[text, conf, x0,y0,x1,y1 (shares, y from the top)]..]}
import Foundation; import Vision; import ImageIO
let lang=["vi-VT","en-US","zh-Hant","ja-JP"]; var files:[String]=[]; while let l=readLine(){ files.append(l) }
let lock=NSLock()
DispatchQueue.concurrentPerform(iterations: files.count){ i in autoreleasepool{
  let f=files[i]; guard let s=CGImageSourceCreateWithURL(URL(fileURLWithPath:f) as CFURL,nil), let im=CGImageSourceCreateImageAtIndex(s,0,nil) else { return }
  let r=VNRecognizeTextRequest(); r.recognitionLevel = .accurate; r.recognitionLanguages=lang; r.usesLanguageCorrection=false; r.minimumTextHeight=0.012
  try? VNImageRequestHandler(cgImage:im).perform([r])
  let t:[[Any]]=(r.results ?? []).compactMap{ o in guard let c=o.topCandidates(1).first else {return nil}; let b=o.boundingBox; return [c.string,Double(c.confidence),b.minX,1-b.maxY,b.maxX,1-b.minY] }
  if let d=try? JSONSerialization.data(withJSONObject:["f":f,"t":t]) { lock.lock(); print(String(data:d,encoding:.utf8)!); lock.unlock() }
}}
