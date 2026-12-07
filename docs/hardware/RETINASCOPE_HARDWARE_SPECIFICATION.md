# RetinaScope Hardware & Optical Integration Specification

**Document Version:** 2.0.0  
**Project:** CardioVisionAI Research Platform  
**Optical Front-End:** oDocs Eye Care VisoScope 2.0 (Smartphone Indirect Ophthalmoscopy Adapter)  
**Capture Device:** Samsung Galaxy M53 (108 MP Nona-Binning Camera Sensor)  
**Edge Receiver:** CardioVisionAI Local Apple Silicon Workstation (`RetinaScope V2` LAN Sync)

---

## 1. Executive Overview

The **RetinaScope** hardware subsystem provides an accessible, portable, non-mydriatic fundus imaging workflow designed to interface directly with the **CardioVisionAI** local Apple Silicon inference workstation. By pairing the open-source, 3D-printed **oDocs Eye Care VisoScope 2.0** optical adapter with a **Samsung Galaxy M53** smartphone (108 MP Nona-Binning primary sensor) and our local LAN synchronization protocol (`RetinaScope V2`), the system enables high-resolution retinal fundus acquisition and local five-model Core ML analysis without relying on costly desktop fundus cameras or cloud uploads.

```
       [Patient Eye]
             │
     ┌───────────────────────┐
     │ oDocs VisoScope 2.0   │  ◄── Open-Source 3D-Printed SIO Adapter (20D Optics, ~45° FOV)
     └───────────┬───────────┘
                 │
     ┌───────────┴───────────┐
     │  Samsung Galaxy M53   │  ◄── 108 MP Nona-Binning Primary Sensor (Universal Mount)
     └───────────┬───────────┘
                 │  Local LAN Wi-Fi HTTP/SSE Sync (RetinaScope Protocol V2)
                 ▼
     ┌───────────────────────┐
     │   CardioVisionAI      │
     │   Apple Silicon Edge  │  ◄── Native arm64 Rust + Core ML (5 Models, 359.8 ms median)
     └───────────────────────┘
```

---

## 2. Optical Front-End: oDocs Eye Care VisoScope 2.0

The physical optical assembly uses the **oDocs Eye Care VisoScope 2.0**, an open-source, Selective Laser Sintering (SLS) 3D-printed handheld smartphone indirect ophthalmoscopy (SIO) adapter:

| Component | Specification | Operational Purpose |
| :--- | :--- | :--- |
| **Optical Adapter** | oDocs Eye Care VisoScope 2.0 | Open-source, reproducible handheld SIO retinal imaging adapter. |
| **Objective Optics** | 20D condensing lens configuration | Forms an inverted aerial fundus image with ~45° retinal field of view. |
| **Chassis Construction** | SLS 3D-printed opaque enclosure | Lightweight, durable, low-cost portable optical alignment housing. |
| **Smartphone Mount** | Universal sliding smartphone holder | Securely aligns the smartphone rear camera along the optical axis. |

---

## 3. Capture Device: Samsung Galaxy M53 (108 MP Nona-Binning)

Retinal captures are acquired using a **Samsung Galaxy M53** mounted directly in the VisoScope 2.0 universal holder:

| Parameter | Specification | Rationale |
| :--- | :--- | :--- |
| **Primary Sensor** | 108 MP wide-angle sensor with **9-in-1 Nona-Binning** | Combines nine adjacent pixels into one larger effective pixel (12 MP binned output), improving low-light sensitivity and signal-to-noise ratio in non-mydriatic fundus imaging. |
| **Aperture** | f/1.8 primary lens | Maximizes photon collection through the 20D condensing optics under safe illumination levels. |
| **Output Encoding** | High-quality JPEG (preserved byte-for-byte on intake) | Avoids re-compression artifacts around fine microvascular lesions (microaneurysms, hemorrhages, exudates). |
| **Network Transport** | Local LAN Wi-Fi (`RetinaScope V2`) | Transfers captures directly to the local workstation with zero external cloud upload. |

---

## 4. Local Edge Synchronization Protocol (RetinaScope V2)

The workstation operates a dedicated, hardened HTTP and SSE (Server-Sent Events) synchronization service implemented in `artifacts/api-server/src/routes/retinascope-v2.ts`.

### 4.1 State Machine Lifecycle

```
     [Idle / Ready]
           │
           │  POST /retinascope/captures (with x-retinascope-key)
           ▼
     [Received] ─── SHA-256 Verified, Atomic Write to captures/<id>/
           │
           │  POST /retinascope/prepare (Optional automated centering)
           ▼
     [Prepared] ─── Circular Masking, Quality Assurance Check
           │
           │  POST /retinascope/analyze (Trigger ML Engine)
           ▼
     [Analyzing] ── EyeQ → EyePACS → SegFormer-B0 → YOLO11x → RETFound ViT-L
           │
           ├─────────────────────────┐
           ▼                         ▼
     [Completed]                  [Failed]
           │                         │
           └────────────┬────────────┘
                        │
                        ▼
               [Release / Reset]
```

### 4.2 Endpoint Reference

#### 1. Device Pairing & Health Check
- **Route:** `GET /retinascope/status`
- **Access:** Local & Remote Phone
- **Response:**
  ```json
  {
    "protocol_version": 2,
    "capabilities": [
      "original-jpeg-preparation",
      "durable-idempotency",
      "sha256-receipt"
    ],
    "state": "ready",
    "capture_id": null,
    "received_at": null,
    "has_active_lease": false
  }
  ```

#### 2. Real-Time Telemetry Stream
- **Route:** `GET /retinascope/events`
- **Protocol:** Server-Sent Events (`text/event-stream`)
- **Headers:** `Cache-Control: no-cache`, `Connection: keep-alive`
- **Events Emitted:**
  - `state`: Emits `status()` payload whenever state changes or a new capture is ingested.

#### 3. Image Capture Ingestion
- **Route:** `POST /retinascope/captures`
- **Security:** Requires header `x-retinascope-key: <RETINASCOPE_SHARED_SECRET>` validated with constant-time `crypto.timingSafeEqual`.
- **Payload Schema:**
  ```json
  {
    "capture_id": "cap_20261010_0142_89a1",
    "image_mime": "image/jpeg",
    "image_base64": "<base64_encoded_image_bytes>",
    "device_id": "retinascope-galaxy-m53-unit-01",
    "metadata": {
      "patient_id": "ANON_88921",
      "eye": "OD",
      "optical_adapter": "oDocs_VisoScope_2.0",
      "camera_device": "Samsung_Galaxy_M53_108MP_NonaBinning"
    }
  }
  ```
- **Atomicity & Storage Guarantee:**
  - The image bytes are written to a temporary `.part` file with restricted `0o600` permissions.
  - An OS `fsync` is performed before atomic rename to `captures/<capture_id>/image.jpg`.
  - A SHA-256 checksum is computed over the raw payload and stored in `record.json`.

#### 4. Automated Preparation
- **Route:** `POST /retinascope/prepare`
- **Access:** Desktop Localhost Only
- **Function:** Computes the region of interest and preserves uncropped JPEGs byte-for-byte when no geometric transformation is required, then hands off to the native Rust/Core ML inference service.

---

## 5. Automated Image Quality & Intake Verification

Prior to full diagnostic review, every acquired fundus image passes through CardioVisionAI's automated intake and quality pipeline:

1. **Integrity Check:** SHA-256 receipt verification and atomic disk persistence.
2. **Quality Tiering (EyeQ / ConvNeXt-Tiny):** Automated classification into `Good`, `Usable`, or `Reject`.
3. **Multi-Model Retinal Analysis:** EyePACS 5-grade diabetic retinopathy + analytical Grad-CAM, SegFormer-B0 per-class lesion masks, YOLO11x focal lesion detections, and exploratory RETFound ViT-Large + Rust ClinicalHead outputs.
