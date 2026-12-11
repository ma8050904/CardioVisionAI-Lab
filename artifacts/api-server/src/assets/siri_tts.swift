import AVFoundation
import Foundation

// Usage: siri-tts --out /path/to/output.wav [--lang en|ar] [--voice <identifier>]
// Reads UTF-8 text from stdin and writes a standard 16-bit PCM WAV file using macOS AVSpeechSynthesizer.

var outPath: String? = nil
var langArg: String? = nil
var voiceIdArg: String? = nil

let args = CommandLine.arguments
var i = 1
while i < args.count {
    switch args[i] {
    case "--out":
        if i + 1 < args.count { outPath = args[i + 1]; i += 2 } else { i += 1 }
    case "--lang":
        if i + 1 < args.count { langArg = args[i + 1].lowercased(); i += 2 } else { i += 1 }
    case "--voice":
        if i + 1 < args.count { voiceIdArg = args[i + 1]; i += 2 } else { i += 1 }
    default:
        i += 1
    }
}

guard let outputPath = outPath, !outputPath.isEmpty else {
    fputs("Error: --out <wav_path> is required\n", stderr)
    exit(2)
}

let inputData = FileHandle.standardInput.readDataToEndOfFile()
guard let rawText = String(data: inputData, encoding: .utf8) else {
    fputs("Error: invalid UTF-8 input\n", stderr)
    exit(2)
}
let text = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
if text.isEmpty {
    fputs("Error: empty input text\n", stderr)
    exit(2)
}

func containsArabic(_ str: String) -> Bool {
    for scalar in str.unicodeScalars {
        if (0x0600...0x06FF).contains(scalar.value) || (0x0750...0x077F).contains(scalar.value) {
            return true
        }
    }
    return false
}

let isArabic = (langArg == "ar") || (langArg == nil && containsArabic(text))
let allVoices = AVSpeechSynthesisVoice.speechVoices()

func selectVoice() -> AVSpeechSynthesisVoice? {
    if let explicit = voiceIdArg, !explicit.isEmpty,
       let v = AVSpeechSynthesisVoice(identifier: explicit) {
        return v
    }

    // Final release is strictly English-only.
    // Prefer Siri Voice 4 (com.apple.siri.natural.Nora), then any English Siri voice, then en-US.
    if let siri4 = AVSpeechSynthesisVoice(identifier: "com.apple.siri.natural.Nora") {
        return siri4
    }
    if let anySiriEn = allVoices.first(where: {
        $0.language.lowercased().hasPrefix("en") && $0.identifier.lowercased().contains("siri")
    }) {
        return anySiriEn
    }
    return AVSpeechSynthesisVoice(language: "en-US")
}

guard let chosenVoice = selectVoice() else {
    fputs("Error: no suitable AVSpeechSynthesisVoice found\n", stderr)
    exit(3)
}

var audioFile: AVAudioFile? = nil
var totalFrames: UInt32 = 0
var finished = false
var writeError: Error? = nil
var lastBufferAt: Date? = nil

final class SynthDelegate: NSObject, AVSpeechSynthesizerDelegate {
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        finished = true
    }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        finished = true
    }
}

let synth = AVSpeechSynthesizer()
let delegate = SynthDelegate()
synth.delegate = delegate

let utterance = AVSpeechUtterance(string: text)
utterance.voice = chosenVoice
utterance.rate = AVSpeechUtteranceDefaultSpeechRate

let outputURL = URL(fileURLWithPath: outputPath)
try? FileManager.default.removeItem(at: outputURL)

synth.write(utterance) { buffer in
    guard let pcmBuffer = buffer as? AVAudioPCMBuffer else {
        finished = true
        return
    }
    if pcmBuffer.frameLength == 0 {
        finished = true
        return
    }
    do {
        if audioFile == nil {
            let srcFormat = pcmBuffer.format
            // Write standard 16-bit signed integer PCM WAV for universal browser/WebView playback
            let wavSettings: [String: Any] = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: srcFormat.sampleRate,
                AVNumberOfChannelsKey: srcFormat.channelCount,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsNonInterleaved: false
            ]
            audioFile = try AVAudioFile(
                forWriting: outputURL,
                settings: wavSettings,
                commonFormat: srcFormat.commonFormat,
                interleaved: srcFormat.isInterleaved
            )
        }
        try audioFile?.write(from: pcmBuffer)
        totalFrames += pcmBuffer.frameLength
        lastBufferAt = Date()
    } catch {
        writeError = error
        finished = true
    }
}

// Allow generous synthesis time proportional to text length (min 15s, max 120s).
// On macOS 15+, AVSpeechSynthesizer.write() may emit all PCM frames without a trailing
// 0-frame sentinel buffer; detect completion cleanly via delegate or 0.6s post-audio drain.
let timeoutSeconds = min(120.0, max(15.0, Double(text.count) * 0.08))
let deadline = Date().addingTimeInterval(timeoutSeconds)
while !finished && Date() < deadline {
    if totalFrames > 0, let last = lastBufferAt, Date().timeIntervalSince(last) >= 0.6 {
        finished = true
        break
    }
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.02))
}

audioFile = nil

if let err = writeError {
    fputs("Error writing WAV: \(err.localizedDescription)\n", stderr)
    exit(4)
}

if !finished || totalFrames == 0 {
    fputs("Error: synthesis did not produce audio (finished=\(finished), frames=\(totalFrames))\n", stderr)
    exit(5)
}

// Emit metadata on stdout for logging/diagnostics
print("{\"voice\":\"\(chosenVoice.name)\",\"identifier\":\"\(chosenVoice.identifier)\",\"language\":\"\(chosenVoice.language)\",\"frames\":\(totalFrames)}")
