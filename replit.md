# Cardio Vision AI

**Author:** Muhammad Al-Sharti

A full-stack professional medical AI web platform that analyzes retinal fundus images to predict cardiovascular disease risk. Replaces a Gradio interface with a world-class dark medical AI aesthetic.

## Architecture

### Services

| Service | Port | Tech |
|---------|------|------|
| Python ML Service | 8000 | FastAPI + PyTorch |
| Node.js API Server | 8080 | Express + TypeScript |
| React Frontend | (dynamic) | Vite + React + Framer Motion |

### Directory Structure

```
artifacts/
  ml-service/         # Python FastAPI ML backend
    main.py           # Inference, Grad-CAM, TTS, email endpoints
    requirements.txt
  api-server/         # Node.js API proxy + Gemini routes
    src/
      routes/
        cardio.ts     # Cardio analysis routes
        gemini/       # Gemini conversation management
  cardio-vision/      # React Vite frontend
    src/
      components/cardio/  # UI components
      hooks/          # API hooks
      pages/          # Pages
  cardio-vision-mobile/  # Expo React Native mobile app (iOS/Android)
    app/
      _layout.tsx     # Root layout with QueryClient + ErrorBoundary
      (tabs)/
        _layout.tsx   # Tab navigation (NativeTabs with liquid glass on iOS 26+)
        index.tsx     # Analysis screen (image picker + AI diagnosis)
        chat.tsx      # Medical chatbot (Arabic RTL)
        voice.tsx     # Voice assistant with expo-audio
        about.tsx     # App info & features

lib/
  api-spec/           # OpenAPI specification
  api-client-react/   # Generated React Query hooks
  api-zod/            # Generated Zod validators
  db/                 # Drizzle ORM schema + DB
  integrations-gemini-ai/  # Gemini AI client (Replit integration)
```

## Key Features

1. **Retinal Analysis**: EfficientNet-B0 model classifies 5 risk classes (Normal/Mild/Moderate/Severe/Proliferative)
2. **Grad-CAM Heatmaps**: Visual attention maps showing what the AI focused on
3. **AI Insights**: Gemini-powered Arabic medical clinical reports
4. **Interactive Chat**: Arabic medical chatbot using Gemini AI (no diabetes mentions per medical protocol)
5. **Voice Assistant**: Record audio → Gemini STT → medical AI response → edge-tts TTS
6. **Email Reports**: HTML email with inline Grad-CAM image via Gmail SMTP. Each email also carries a downloadable PDF attachment that mirrors the in-body report (rendered with WeasyPrint from the same HTML, with the Grad-CAM embedded as a data URI). Filename: `cardio-vision-report-<diagnosis>-<YYYY-MM-DD>.pdf`. PDF generation is best-effort: if WeasyPrint or its system libs (pango, cairo, gdk-pixbuf, harfbuzz, fontconfig) fail at runtime, the failure is logged and the email is still sent without the attachment.

## Model

- **File**: `attached_assets/final_model_(1)_1774251582047.pth`
- **Architecture**: EfficientNet-B0 (5 output classes)
- **Transform**: Resize(224,224) + ToTensor + Normalize([0.485,0.456,0.406],[0.229,0.224,0.225])
- **Risk Calculation**: base_risk[class] × (0.5 + confidence/2)

## Environment Variables

- `ML_SERVICE_URL`: URL of Python ML service (default: `http://localhost:8000`)
- `GMAIL_SENDER`: Gmail address for sending reports (optional)
- `GMAIL_APP_PASSWORD`: Gmail app password for SMTP (optional)
- `AI_INTEGRATIONS_GEMINI_BASE_URL`: Auto-set by Replit Gemini integration
- `AI_INTEGRATIONS_GEMINI_API_KEY`: Auto-set by Replit Gemini integration
- `DATABASE_URL`: PostgreSQL database URL (auto-provisioned)

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | /api/cardio/analyze | Analyze retinal image |
| POST | /api/cardio/chat | AI medical chat |
| POST | /api/cardio/voice | Voice interaction (STT + TTS) |
| POST | /api/cardio/email | Send email report |
| GET | /api/healthz | API health check |

## Database Schema

- `conversations`: Gemini conversation sessions
- `messages`: Chat messages per conversation

## Gemini Model Pinning (Task #9, 2026-04-19)

- **Standard text/image** (retina validation, /inference, /chat, /gemini-insights):
  `gemini-3.1-pro-preview` (primary) → `gemini-2.5-pro` → `gemini-2.5-flash` (fallbacks).
  Pinned in `PREFERRED_MODELS` in `artifacts/ml-service/main.py`.
- **Voice (`/voice-understand`)**: bridges to Google's Multimodal Live API
  via `gemini-3.1-flash-live-preview` (the only `*-live` model in the 3.1
  family). On any Live failure, falls back to the prior REST chain
  (`gemini-2.5-flash` understand + `gemini-2.5-flash-preview-tts` synth,
  voice "Kore"). Each request opens its own Live session; client contract
  unchanged (`{ reply_text, audio_base64 }` WAV).
- Extra dep: `pydub` (with system `ffmpeg`) for transcoding browser webm /
  mobile m4a → 16 kHz mono PCM for Live input.

## Workflows

- **ML Service**: `cd artifacts/ml-service && python main.py` (port 8000)
- **API Server**: `pnpm --filter @workspace/api-server run dev` (port 8080)
- **Frontend**: `pnpm --filter @workspace/cardio-vision run dev` (dynamic port)
