import { useState, useRef, useEffect } from "react";
import { ChatHistoryItem } from "@workspace/api-client-react";
import { useCardio } from "@/hooks/use-cardio";
import { Send, Bot, User } from "lucide-react";
import { motion } from "framer-motion";
import { cn, getApiUrl } from "@/lib/utils";
import { useLanguage } from "@/lib/language-context";

import type { PartialAnalysis } from "@/hooks/use-analyze-stream";

interface ChatPanelProps {
  result: PartialAnalysis;
}

export function ChatPanel({ result }: ChatPanelProps) {
  const { lang, t } = useLanguage();
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<ChatHistoryItem[]>([]);
  const { chatMutation } = useCardio();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [history, chatMutation.isPending]);

  const [translating, setTranslating] = useState(false);
  const prevLangRef = useRef(lang);

  useEffect(() => {
    if (lang === prevLangRef.current) return;
    prevLangRef.current = lang;

    setHistory((currentHistory) => {
      if (currentHistory.length === 0) return currentHistory;
      
      const doTranslate = async () => {
        setTranslating(true);
        try {
          const baseUrl = getApiUrl();
          const url = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
          
          const texts = currentHistory.map(h => h.content);
          const res = await fetch(`${url}/api/cardio/translate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ texts, target_lang: lang }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.translated_texts && data.translated_texts.length === currentHistory.length) {
              setHistory(prev => prev.map((h, i) => ({ ...h, content: data.translated_texts[i] })));
            }
          }
        } catch (e) {
          console.error("Translation failed:", e);
        } finally {
          setTranslating(false);
        }
      };
      doTranslate();
      return currentHistory;
    });
  }, [lang]);

  const sendMessage = (messageText: string) => {
    if (!messageText.trim() || chatMutation.isPending) return;

    const prevHistory = [...history];
    setHistory((prev) => [...prev, { role: "user", content: messageText }]);
    setInput("");

    chatMutation.mutate(
      {
        data: {
          message: messageText,
          diagnosis: result.diagnosis,
          explanation: result.explanation,
          advice: result.advice,
          history: prevHistory,
          lang,
        },
      },
      {
        onSuccess: (res) => {
          setHistory((prev) => [...prev, { role: "assistant", content: res.reply }]);
        },
        onError: (err: unknown) => {
          const e = err as {
            status?: number;
            data?: { error?: string; detail?: string };
            message?: string;
          };
          const detail = e?.data?.error ?? e?.data?.detail ?? e?.message ?? "";
          const isQuota = e?.status === 429 || /quota|exhaust|429|RESOURCE_EXHAUSTED/i.test(detail);
          const friendly = isQuota
            ? "Sorry, the smart assistant is temporarily unavailable because the daily usage limit has been exceeded. Please try again later."
            : "Could not reach the smart assistant at the moment. Please try again.";
          setHistory((prev) => [...prev, { role: "assistant", content: friendly }]);
        },
      }
    );
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const suggestedQuestions = ["What is my diagnosis?", "Is my condition serious?", "What is the medical advice?", "Explain GradCAM"];

  return (
    <div className="flex flex-col h-[600px] bg-card/70 backdrop-blur-xl rounded-[2rem] border border-white/20 overflow-hidden shadow-[0_8px_40px_rgba(0,40,80,0.4)] transition-all duration-500 hover:scale-[1.01] hover:shadow-[0_15px_40px_rgba(0,40,80,0.5)] font-sans dir-ltr" dir="ltr">
      {/* Header */}
      <div className="p-6 bg-white/10 border-b border-white/15 flex items-center gap-4">
        <div className="p-3 bg-[#1A87C5]/30 text-white rounded-xl border border-white/30 shadow-[0_0_15px_rgba(26,135,197,0.2)]">
          <Bot className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-xl font-bold text-white">{t("chatTitle")}</h3>
          <p className="text-sm text-white/60">{t("chatSubtitle")}</p>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-6">
        {history.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 my-auto">
            <Bot className="w-16 h-16 mb-4 text-[#1A87C5] opacity-80 animate-pulse" />
            <p className="leading-relaxed text-white/70 mb-6 max-w-sm font-semibold">{t("chatWelcome")}</p>
            
            {/* Suggested Chips */}
            <div className="flex flex-wrap gap-2.5 justify-center max-w-md">
              {suggestedQuestions.map((q, idx) => (
                <motion.button
                  key={idx}
                  onClick={() => sendMessage(q)}
                  whileHover={{ scale: 1.04, backgroundColor: "rgba(255, 255, 255, 0.15)" }}
                  whileTap={{ scale: 0.96 }}
                  className="px-4 py-2 text-xs md:text-sm font-bold text-white bg-white/10 rounded-full border border-white/20 hover:border-white/40 shadow-sm transition-all cursor-pointer"
                >
                  {q}
                </motion.button>
              ))}
            </div>
          </div>
        )}

        {history.map((msg, i) => {
          const isUser = msg.role === 'user';
          return (
            <motion.div
              initial={{ opacity: 0, y: 15, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              key={i}
              className={cn(
                "flex gap-3 w-full items-start",
                isUser ? "justify-end" : "justify-start"
              )}
            >
              {/* AI Avatar */}
              {!isUser && (
                <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 border bg-[#1A87C5]/20 border-[#1A87C5]/45 text-white shadow-[0_0_12px_rgba(26,135,197,0.3)]">
                  <Bot className="w-5 h-5" />
                </div>
              )}
              
              <div className={cn(
                "max-w-[75%] rounded-2xl p-4 shadow-lg border backdrop-blur-md transition-all duration-300",
                isUser
                  ? "bg-gradient-to-br from-[#1A87C5] to-[#2563EB] text-white border-white/25 rounded-tr-none"
                  : "bg-white/10 text-white border-white/15 rounded-tl-none"
              )}>
                <p className="whitespace-pre-wrap leading-relaxed text-sm font-semibold">{msg.content}</p>
              </div>

              {/* User Avatar */}
              {isUser && (
                <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 border bg-white/15 border-white/25 text-white">
                  <User className="w-5 h-5" />
                </div>
              )}
            </motion.div>
          );
        })}

        {(chatMutation.isPending || translating) && (
          <div className="flex gap-3 w-full items-start justify-start">
            <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 border bg-[#1A87C5]/20 border-[#1A87C5]/45 text-white shadow-[0_0_12px_rgba(26,135,197,0.3)]">
              <Bot className="w-5 h-5" />
            </div>
            <div className="bg-white/10 border border-white/15 rounded-2xl rounded-tl-none p-4 flex gap-1.5 items-center shadow-lg backdrop-blur-md">
              <motion.div className="w-2 h-2 rounded-full bg-white/80" animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.8, ease: "easeInOut" }} />
              <motion.div className="w-2 h-2 rounded-full bg-white/80" animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.8, delay: 0.2, ease: "easeInOut" }} />
              <motion.div className="w-2 h-2 rounded-full bg-white/80" animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.8, delay: 0.4, ease: "easeInOut" }} />
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <form onSubmit={handleSend} className="p-4 bg-white/10 border-t border-white/15 flex gap-3">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder={t("chatPlaceholder")}
          className="flex-1 bg-white/10 border border-white/25 rounded-xl px-5 py-4 text-white placeholder:text-white/40 focus:outline-none focus:border-white/60 focus:ring-2 focus:ring-white/20 transition-all font-sans"
          disabled={chatMutation.isPending}
        />
        <button
          type="submit"
          disabled={chatMutation.isPending || !input.trim()}
          className="px-6 py-4 bg-white/90 text-blue-900 rounded-xl font-bold hover:bg-white hover:shadow-[0_0_20px_rgba(255,255,255,0.4)] transition-all disabled:opacity-40 flex items-center justify-center"
        >
          <Send className={cn("w-5 h-5", lang === "ar" ? "" : "rotate-180")} />
        </button>
      </form>
    </div>
  );
}
