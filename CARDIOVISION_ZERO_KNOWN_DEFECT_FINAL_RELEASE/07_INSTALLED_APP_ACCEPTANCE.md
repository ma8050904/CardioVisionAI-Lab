# Installed macOS application acceptance

The re-signed Apple Silicon Tauri v2 application was installed at `/Applications/Cardio Vision AI.app`. Strict signing verification passed for the app, and the mounted release DMG contained the same signed resources and executable. The bundle verifier checked all 26 entries in the native model and metadata inventory, including the seven Core ML model packages. The DMG makes the application available for local research installation. The development signature was used on this machine.

## Blank screen and graphical checks

The blank window was reproduced while the offline test process held the Tauri single-instance socket. A normal launch forwarded to that process. The WebKit networking subprocess hit POSIX permission error 1 on the frontend loopback port and failed provisional navigation. The gateway and Rust sidecar were healthy, and the proxy served the JavaScript and CSS with the expected types. The native WebKit probe loaded the same assets outside the test sandbox, mounted React, and captured no startup JavaScript exceptions or console errors. The production app rendered normally after the test instance exited. The packaged Inter font now loads locally, preserving the existing typeface.

| Installed graphical workflow | Observed result |
| --- | --- |
| Startup and upload | Normal English start screen, native image picker, C01 file preview and analysis |
| Retinal views | Original fundus, focal lesion detections, attention overlay, lesion-area masks, vascular measurements and enlarged view |
| Report | English case report with dates, exact AVR, limitations, and verified source labeling. The wording treats the Normal result as a screening category. |
| Council | Opened the case overview, specialist reviews, debate, executive verdict and follow-up. The C01 follow-up preserved AVR 0.639. |
| Siri narration | Started the full CMO narration, paused and resumed at 11 seconds of a 71-second track and stopped it through the native window. |
| Saved report printing | The signed app served the authorized report to the local Safari GUI. Save as PDF / Print opened macOS print preview with four pages and the PDF option. |
| RetinaScope V2 | A local V2 fixture drove the final native GUI from Ready for Capture into analysis and a saved C05-derived report. The protocol receipt reached completed and the original JPEG was preserved byte-for-byte. |
| Case and application lifecycle | New Scan returned to upload and cleared the prior report and Council. The separate campaign verified encrypted persistence and successful retrieval after restart. Normal Quit shut down the gateway, Rust and Bonjour children and freed the singleton. |

The RetinaScope check exercised the actual packaged receiver with a protocol fixture. Physical capture and optical validation were outside the test setup. The backend offline campaign used outbound network restrictions, and the final renderer probe observed only loopback resources.

## Local runtime configuration

The DMG carries the Tauri renderer, packaged Node gateway and native inference stack. MedGemma uses the provisioned private MLX runtime with arm64 Python 3.12.15, MLX 0.32.5, MLX-LM 0.32.2, the frozen base weights, and Balanced V3. The installed TTS path uses macOS speech synthesis and the local Apple Swift toolchain. Siri Voice 4 or the configured installed English system voice is used when available.

The verified runtime is archived with `sidecar/`, `adapter/`, `model/`, and `venv/`. The Python virtual environment references the host's Homebrew arm64 interpreter. Restore it with the archived package inventory if the interpreter path changes. The normal installation reads `~/.cardiovision.env`. Set `CARDIO_LOCAL_MEDGEMMA=1` and point `CARDIO_SIDECAR_PYTHON`, `CARDIO_SIDECAR_SCRIPT`, `CARDIO_MEDGEMMA_MODEL_DIR` and `CARDIO_MEDGEMMA_ADAPTER_DIR` to the archived-equivalent paths. The installed configuration and assets were verified on the target M5.

[Renderer diagnostics](raw_evidence/renderer-diagnostic-notes.md) · [V2 capture receipt](raw_evidence/retinascope-gui-fixture.json) · [Packaged acceptance results](raw_evidence/installed-acceptance.json)
