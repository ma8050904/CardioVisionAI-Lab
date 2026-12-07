import {
  useCardioChat,
  useCardioVoice,
} from "@workspace/api-client-react";

export function useCardio() {
  const chatMutation = useCardioChat();
  const voiceMutation = useCardioVoice();

  return {
    chatMutation,
    voiceMutation,
  };
}
