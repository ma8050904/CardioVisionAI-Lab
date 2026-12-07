import type { AnalysisResult } from "@workspace/api-client-react";

interface LiveVoiceAssistantProps {
  result: AnalysisResult;
}

/**
 * Disabled in 100% on-device offline mode (no cloud voice endpoints).
 */
export function LiveVoiceAssistant(_props: LiveVoiceAssistantProps) {
  return null;
}
