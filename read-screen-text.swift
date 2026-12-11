import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
// Vision measures from the bottom. Exclude the top navigation and bottom system controls.
request.regionOfInterest = CGRect(x: 0, y: 0.06, width: 1, height: 0.76)
let image = URL(fileURLWithPath: CommandLine.arguments[1])
try VNImageRequestHandler(url: image).perform([request])
for line in request.results ?? [] {
    if let text = line.topCandidates(1).first?.string {
        print(text)
    }
}
