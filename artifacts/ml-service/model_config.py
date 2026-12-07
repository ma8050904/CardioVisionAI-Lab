# Centralized model configurations
# Product Owner Architecture Decision: Gemini 3.8 Flash is the ONLY authorized LLM.

# Text & Vision models — EXCLUSIVELY Gemini 3.8 Flash (Verified Google API model ID)
PREFERRED_MODELS = [
    "gemini-3.8-flash"
]

# TTS models
VOICE_TTS_MODELS = [
    "gemini-3.8-flash-tts"
]

# Preferred voice for TTS
VOICE_TTS_VOICE_NAME = "Aoede" # Standard voice, or 'Puck', 'Charon', 'Kore', 'Fenrir'
