# CardioVisionAI — Primary Test Suite Transcripts

**Git Revision**: `6f8ca3a`  
**Timestamp**: 2026-10-10 16:16:01 UTC  
**Environment**: macOS (Apple Silicon MPS, Python 3.9.6, Node 22.x, pnpm)

---

## 1. Workspace TypeScript Typecheck (`pnpm typecheck`)
- **Exit Code**: `0`
- **Duration**: `3.04s`

```text
Scope: 3 of 9 workspace projects
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/cardio-vision typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck: Done
artifacts/api-server typecheck: Done
artifacts/cardio-vision typecheck: Done
```

---

## 2. ML Service Pytest Suite (`pytest artifacts/ml-service/tests/`)
- **Exit Code**: `0`
- **Duration**: `18.11s`

```text
============================= test session starts ==============================
platform darwin -- Python 3.9.6, pytest-8.4.2, pluggy-1.6.0
rootdir: /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy
configfile: pyproject.toml
plugins: anyio-4.12.1
collected 30 items

artifacts/ml-service/tests/test_fundus_prepare.py ....                   [ 13%]
artifacts/ml-service/tests/test_main.py .s..                             [ 26%]
artifacts/ml-service/tests/test_medical_council.py ....                  [ 40%]
artifacts/ml-service/tests/test_runtime_remediation.py ........          [ 66%]
artifacts/ml-service/tests/test_unified_engine.py ..........             [100%]

=============================== warnings summary ===============================
../../CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/genai/types.py:9908
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/genai/types.py:9908: PydanticDeprecatedSince212: Using `@model_validator` with mode='after' on a classmethod is deprecated. Instead, use an instance method. See the documentation at https://docs.pydantic.dev/2.13/concepts/validators/#model-after-validator. Deprecated in Pydantic V2.12 to be removed in V3.0.
    def validate_name(cls, model: 'Metric') -> 'Metric':

../../CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/auth/__init__.py:54
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/auth/__init__.py:54: FutureWarning: You are using a Python version 3.9 past its end of life. Google will update google-auth with critical bug fixes on a best-effort basis, but not with any other fixes or features. Please upgrade your Python version, and then update google-auth.
    warnings.warn(eol_message.format("3.9"), FutureWarning)

../../CardioVisionAI-Training/.venv/lib/python3.9/site-packages/urllib3/__init__.py:35
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/urllib3/__init__.py:35: NotOpenSSLWarning: urllib3 v2 only supports OpenSSL 1.1.1+, currently the 'ssl' module is compiled with 'LibreSSL 2.8.3'. See: https://github.com/urllib3/urllib3/issues/3020
    warnings.warn(

../../CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/oauth2/__init__.py:40
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/google/oauth2/__init__.py:40: FutureWarning: You are using a Python version 3.9 past its end of life. Google will update google-auth with critical bug fixes on a best-effort basis, but not with any other fixes or features. Please upgrade your Python version, and then update google-auth.
    warnings.warn(eol_message.format("3.9"), FutureWarning)

artifacts/ml-service/main.py:1778
  /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/ml-service/main.py:1778: DeprecationWarning: 
          on_event is deprecated, use lifespan event handlers instead.
  
          Read more about it in the
          [FastAPI docs for Lifespan Events](https://fastapi.tiangolo.com/advanced/events/).
          
    @app.on_event("shutdown")

../../CardioVisionAI-Training/.venv/lib/python3.9/site-packages/fastapi/applications.py:4579
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/fastapi/applications.py:4579: DeprecationWarning: 
          on_event is deprecated, use lifespan event handlers instead.
  
          Read more about it in the
          [FastAPI docs for Lifespan Events](https://fastapi.tiangolo.com/advanced/events/).
          
    return self.router.on_event(event_type)

artifacts/ml-service/tests/test_unified_engine.py::test_p1_eyeq_quality_gate
  /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/ml-service/eyeq_preprocessing.py:58: RuntimeWarning: Mean of empty slice.
    center[0]=np.where(x>x.max()*0.95)[0].mean()

artifacts/ml-service/tests/test_unified_engine.py::test_p1_eyeq_quality_gate
  /Users/mohammedalshourati/CardioVisionAI-Training/.venv/lib/python3.9/site-packages/numpy/core/_methods.py:129: RuntimeWarning: invalid value encountered in scalar divide
    ret = ret.dtype.type(ret / rcount)

artifacts/ml-service/tests/test_unified_engine.py::test_p1_eyeq_quality_gate
  /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/ml-service/eyeq_preprocessing.py:60: RuntimeWarning: Mean of empty slice.
    center[1]=np.where(x>x.max()*0.95)[0].mean()

-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
================== 29 passed, 1 skipped, 9 warnings in 16.95s ==================
```

---

## 3. Express API Gateway Test Suite (`pnpm test` in `artifacts/api-server`)
- **Exit Code**: `0`
- **Duration**: `1.32s`

```text
✔ 1. OpenAPI Specification Contract & Schema Alignment (1.695834ms)
✔ 2. End-to-End Express API Gateway, NDJSON Streaming & Decryption (491.189209ms)
✔ one original, durable receipt, prepared barrier and desktop readiness (962.039167ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1012.363042
```

---

## 4. Hardware E2E Inference Pipeline on Apple Silicon MPS (`scripts/verify_e2e_workflow.py`)
- **Exit Code**: `0`
- **Duration**: `12.14s`

```text
======================================================================
CARDIOVISIONAI END-TO-END APPLICATION WORKFLOW VERIFICATION
======================================================================
Loading test fundus image: /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/test_imgs/retina.jpg
Image dimensions: 512x512 RGB

[Stage 1] Initializing CardioVisionEngine and loading checkpoints...
Engine initialized on mps in 7.96s
Model Status Register:
  - eyeq           : READY
  - eyepacs        : READY
  - segformer      : READY
  - yolo           : READY
  - cvd_clinical   : READY
  - retfound       : READY

[Stage 2] Benchmarking RETFound ViT-Large LoRA forward latency...
RETFound ViT-Large Average Forward Latency: 73.58 ms (mps)

[Stage 3] Executing complete inference pipeline with clinical covariates...

0: 1024x1024 (no detections), 175.0ms
Speed: 8.6ms preprocess, 175.0ms inference, 84.4ms postprocess per image at shape (1, 3, 1024, 1024)
Total Full Pipeline Execution Time: 1641.49 ms

[Stage 4] Validating scientific output contracts...
  EyePACS DR Diagnosis:    Normal (91.1% confidence)
  EyeQ Quality Class:      Good (Acceptable: True)
  Grad-CAM Heatmap Status: ok
  CVD Association Status:  CALCULATED
  Target Predictions (Multitask):
    - CVD     : 46.7%
    - CAD     : 41.1%
    - STROKE  : 47.4%
  Scientific Caveat Verified: Confirmed retrospective classification, NOT longitudinal 10-year risk.
  Language Verification: Verified 0 Arabic characters in output payload.

[Done] Successfully saved verification summary to: /Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy/artifacts/e2e_verification_result.json
======================================================================
```

---

## 5. M5 ChatGPT Manager Unit Tests (`test_chatgpt_manager.py`)
- **Exit Code**: `0`
- **Duration**: `1.09s`

```text
...........
----------------------------------------------------------------------
Ran 11 tests in 0.272s

OK
```
