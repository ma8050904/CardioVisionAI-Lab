import { getApiUrl } from "@/lib/utils";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldAlert, ShieldCheck, Activity, Loader2 } from "lucide-react";

interface CrossValidationProps {
  imageBase64: string;
  localDiagnosis: string;
  riskPercent: number;
  yoloFindings: string;
}

export function CrossValidationWidget({ imageBase64, localDiagnosis, riskPercent, yoloFindings }: CrossValidationProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "match" | "mismatch" | "error">("idle");
  const [result, setResult] = useState<{ is_match: boolean; confidence: number; reasoning: string } | null>(null);

  useEffect(() => {
    if (!imageBase64 || !localDiagnosis) return;

    const runValidation = async () => {
      setStatus("loading");
      try {
        let baseUrl = getApiUrl();
        if (baseUrl && baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
        const url = baseUrl ? `${baseUrl}/api/cardio/cross-validation` : "/api/cardio/cross-validation";
        
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            image_base64: imageBase64.replace(/^data:image\/(jpeg|png);base64,/, ""),
            local_diagnosis: localDiagnosis,
            risk_percent: riskPercent,
            yolo_findings: yoloFindings,
            lang: "en"
          })
        });

        if (!response.ok) throw new Error("Validation failed");

        const data = await response.json();
        setResult(data);
        setStatus(data.is_match ? "match" : "mismatch");
      } catch (err) {
        console.error("Cross validation error:", err);
        setStatus("error");
      }
    };

    runValidation();
  }, [imageBase64, localDiagnosis, riskPercent, yoloFindings]);

  return (
    <div className="bg-slate-900/50 rounded-xl border border-white/5 overflow-hidden backdrop-blur-sm relative">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-cyan-500/20 to-transparent" />
      
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div className="relative">
            {status === "loading" && (
              <div className="h-10 w-10 rounded-full bg-cyan-500/10 flex items-center justify-center relative overflow-hidden">
                <div className="absolute inset-0 bg-cyan-500/20 animate-ping rounded-full" />
                <Activity className="w-5 h-5 text-cyan-400 z-10" />
              </div>
            )}
            {status === "match" && (
              <div className="h-10 w-10 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              </div>
            )}
            {status === "mismatch" && (
              <div className="h-10 w-10 rounded-full bg-rose-500/20 border border-rose-500/30 flex items-center justify-center shadow-[0_0_15px_rgba(244,63,94,0.3)]">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
              </div>
            )}
            {status === "error" && (
              <div className="h-10 w-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                <Activity className="w-5 h-5 text-slate-500" />
              </div>
            )}
          </div>
          
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-white/90">
              Independent Clinical Audit (On-Device MedGemma 2)
            </h3>
            
            <AnimatePresence mode="wait">
              {status === "loading" && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2 mt-1">
                  <Loader2 className="w-3 h-3 text-cyan-400 animate-spin" />
                  <p className="text-xs text-cyan-400/80">Reviewing primary model findings visually...</p>
                </motion.div>
              )}
              
              {status === "match" && result && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-1">
                  <p className="text-xs text-emerald-400 font-medium">Automated Reviewer Concordance ({result.confidence}% reviewer confidence).</p>
                </motion.div>
              )}

              {status === "mismatch" && result && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-1">
                  <p className="text-xs text-rose-400 font-medium">⚠️ Discrepancy detected: human clinical correlation recommended.</p>
                </motion.div>
              )}

              {status === "error" && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-1">
                  <p className="text-xs text-slate-400">Reviewer service connection failed.</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <AnimatePresence>
          {result && status !== "loading" && status !== "error" && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              className="mt-2 bg-black/40 rounded-lg p-3 border border-white/5"
            >
              <p className="text-xs text-white/80 leading-relaxed whitespace-pre-wrap">
                <span className="text-slate-400 font-semibold mr-1.5">Audit Rationale:</span>
                {result.reasoning}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
