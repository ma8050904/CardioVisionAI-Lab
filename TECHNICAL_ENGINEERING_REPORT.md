# CardioVisionAI current engineering report

## Native inference

The arm64 desktop package includes one Rust inference executable, with a statically compiled Objective-C bridge to macOS Core ML. The service verifies model resources against the exported manifest and warms each model before opening the HTTP listener. It binds to loopback and uses a semaphore to bound inference work.

Preprocessing and the ClinicalHead run in Rust. EyeQ and EyePACS use FP16 precision. SegFormer, YOLOv11x, and RETFound use FP32. EyePACS exposes an intermediate feature tensor used for analytical Grad-CAM. The optional late blend combines exploratory association scores under the current model rules.

## Gateway and renderer

The TypeScript gateway retains the analysis streaming contract and mediates model requests for the renderer. It encrypts reports with AES-256-GCM and requires a report access token when retrieving them. RetinaScope captures use pairing, preparation, and an explicit capture lifecycle. The renderer presents results, visualizations, report views, clinician feedback, and the Medical Council.

## Release requirements

The desktop build targets Apple Silicon and macOS 15 or later. Packaging verifies the executable architecture and the 19 model resource files. The current artifact and test references are in the [project report](PROJECT_REPORT.md) and [performance report](PERFORMANCE_REPORT.md).
