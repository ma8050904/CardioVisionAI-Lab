import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AnalysisResult } from "@workspace/api-client-react";
import { fileToBase64, getApiUrl } from "@/lib/utils";
import { toast } from "sonner";

import { Hero } from "@/components/cardio/hero";
import { UploadSection } from "@/components/cardio/upload-section";
import { ResultsPanel } from "@/components/cardio/results-panel";
import { RetinaScopeConnectionBadge, type RetinaScopeState } from "@/components/cardio/retinascope-status";
import { ScanningPanel } from "@/components/cardio/scanning-panel";
import { useAnalyzeStream, type PartialAnalysis } from "@/hooks/use-analyze-stream";
import { useLanguage } from "@/lib/language-context";

export default function Home() {
  const [stage, setStage] = useState<"upload" | "scanning" | "results">("upload");
  const stream = useAnalyzeStream();
  const { lang, t } = useLanguage();
  const [originalImage, setOriginalImage] = useState<string | null>(null);
  const [rsState, setRsState] = useState<RetinaScopeState>("disconnected");
  const [currentCaptureId, setCurrentCaptureId] = useState<string | null>(null);
  const receiverCaptureId = useRef<string | null>(null);
  const [pairing, setPairing] = useState<{ token: string; port: number; addresses: string[] } | null>(null);
  const completionPromise = useRef<Promise<void> | null>(null);
  const [scanPassComplete, setScanPassComplete] = useState(false);
  const [resultsMounted, setResultsMounted] = useState(false);
  const successShown = useRef(false);
  const finishScanPass = useCallback(() => setScanPassComplete(true), []);
  const trackResultsMount = useCallback((node: HTMLDivElement | null) => {
    setResultsMounted(node !== null);
  }, []);

  const beginScanning = (image: string) => {
    successShown.current = false;
    setScanPassComplete(false);
    setOriginalImage(image);
    setStage("scanning");
  };

  useEffect(() => {
    if (stage !== "scanning" || !scanPassComplete || !stream.hasLocal ||
        stream.partial?.is_valid_retina === false || stream.error) return;
    setStage("results");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [stage, scanPassComplete, stream.hasLocal, stream.partial?.is_valid_retina, stream.error]);

  useEffect(() => {
    if (stage !== "results" || !resultsMounted || !stream.isDone || successShown.current) return;
    successShown.current = true;
    toast.success(t("analysisSuccess"), { description: t("checkResultsBelow") });
  }, [stage, resultsMounted, stream.isDone, t]);

  const receiverUrl = (path: string) => {
    let baseUrl = getApiUrl();
    if (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
    return `${baseUrl}/api/retinascope${path}`;
  };

  const updateReceiverState = async (captureId: string, state: "analyzing" | "completed" | "failed") => {
    const response = await fetch(receiverUrl(`/captures/${encodeURIComponent(captureId)}/state`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state }),
    });
    if (!response.ok) throw new Error(`Capture state change failed (${response.status})`);
  };

  const handleReset = () => {
    if (receiverCaptureId.current) {
      void (async () => {
        try {
          await completionPromise.current;
          const response = await fetch(receiverUrl("/ready"), { method: "POST" });
          if (!response.ok) throw new Error(`Receiver reset failed (${response.status})`);
          receiverCaptureId.current = null;
          completionPromise.current = null;
          stream.reset(); setOriginalImage(null); setStage("upload");
          window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Receiver reset failed");
        }
      })();
      return;
    }
    setOriginalImage(null);
    stream.reset();
    setStage("upload");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (stage !== "upload") return;
    let mounted = true;
    const heartbeat = () => {
      if (!document.hidden) void fetch(receiverUrl("/desktop/heartbeat"), { method: "POST" }).catch(() => undefined);
    };
    const visibility = () => {
      if (document.hidden) void fetch(receiverUrl("/desktop/inactive"), { method: "POST", keepalive: true });
      else heartbeat();
    };
    heartbeat();
    void fetch(receiverUrl("/pairing")).then(response => response.ok ? response.json() : null)
      .then(data => { if (mounted) setPairing(data); }).catch(() => undefined);
    const interval = window.setInterval(heartbeat, 3000);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted = false; window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visibility);
      void fetch(receiverUrl("/desktop/inactive"), { method: "POST", keepalive: true }).catch(() => undefined);
    };
  }, [stage]);

  useEffect(() => {
    if (stage !== "upload" || receiverCaptureId.current) return;

    const events = new EventSource(receiverUrl("/events"));
    const startIncomingCapture = async (captureId: string) => {
      if (receiverCaptureId.current) return;
      receiverCaptureId.current = captureId;

      try {
        const response = await fetch(receiverUrl(`/captures/${encodeURIComponent(captureId)}/prepared`));
        if (!response.ok) throw new Error("Unable to load the received capture");
        const capture = await response.json() as { image_base64: string };
        try { await updateReceiverState(captureId, "analyzing"); }
        catch { receiverCaptureId.current = null; return; }
        beginScanning(capture.image_base64);

        await stream.start(
          { image_base64: capture.image_base64, lang, is_from_phone: true },
          {
            onDone: () => {
              completionPromise.current = updateReceiverState(captureId, "completed");
            },
            onError: (message) => {
              void updateReceiverState(captureId, "failed").then(() => fetch(receiverUrl("/ready"), { method: "POST" }))
                .then(() => { receiverCaptureId.current = null; setStage("upload"); })
                .catch(() => undefined);
              toast.error(t("analysisFailed"), { description: message });
            },
          },
        );
      } catch (error) {
        void updateReceiverState(captureId, "failed").then(() => fetch(receiverUrl("/ready"), { method: "POST" }))
          .catch(() => undefined);
        receiverCaptureId.current = null;
        setStage("upload");
        toast.error(t("analysisFailed"), {
          description: error instanceof Error ? error.message : "Unable to start the received capture",
        });
      }
    };

    const onState = (event: MessageEvent<string>) => {
      try {
        const state = JSON.parse(event.data) as { state?: string; capture_id?: string | null };
        if (state.state) setRsState(state.state as RetinaScopeState);
        if (state.capture_id) setCurrentCaptureId(state.capture_id);
        if (state.state === "prepared" && state.capture_id) void startIncomingCapture(state.capture_id);
        if (state.state === "failed" && state.capture_id && !receiverCaptureId.current) {
          toast.error("Image failed EyeQ quality screening on Mac. Please recapture after adjusting lens alignment and lighting.");
          void fetch(receiverUrl("/ready"), { method: "POST", credentials: "omit" }).catch(() => undefined);
        }
      } catch {
        // Ignore malformed local events.
      }
    };

    events.onopen = () => {
      // Transport connection opened; awaiting live client state broadcast from backend
    };
    events.onerror = () => setRsState("disconnected");
    events.addEventListener("state", onState);
    return () => events.close();
  }, [lang, stage, stream.start, t]);

  const handleAnalyze = async (file: File, clinical?: { age?: number; sex?: "male" | "female" }) => {
    try {
      const base64 = await fileToBase64(file);
      beginScanning(base64);
      
      await stream.start(
        {
          image_base64: base64,
          lang,
          age: clinical?.age,
          sex: clinical?.sex,
        },
        {
          onLocal: (p) => {
            if (p.is_valid_retina === false) {
              toast.error(t("invalidImage"), {
                description: t("invalidImageDesc"),
              });
              handleReset();
              return;
            }
          },
          onError: (msg) => {
            toast.error(t("analysisFailed"), { description: msg });
            handleReset();
          },
        },
      );
    } catch {
      toast.error(t("errorTitle"), { description: t("readImageError") });
      handleReset();
    }
  };

  const partial: PartialAnalysis | null = stream.partial;
  const insightsLoading = stream.hasLocal && !stream.hasInsights;

  return (
    <div className="min-h-screen bg-background text-foreground overflow-x-hidden relative">
      {/* Background ambient glow */}
      <div className="fixed top-[20%] left-[-10%] w-[40%] h-[40%] bg-white/10 rounded-full blur-[150px] pointer-events-none opacity-60" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-secondary/20 rounded-full blur-[180px] pointer-events-none opacity-40" />

      <Hero />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 relative z-10">
        <AnimatePresence mode="wait">
          {stage === "upload" && (
            <motion.div
              key="upload"
              initial={{ opacity: 0, y: 25 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, filter: "blur(12px)", transition: { duration: 0.14 } }}
              transition={{ duration: 0.45 }}
            >
              <UploadSection onAnalyze={handleAnalyze} isPending={stream.isPending} />
              <RetinaScopeConnectionBadge state={rsState} captureId={currentCaptureId} className="mt-4" />
            </motion.div>
          )}

          {stage === "scanning" && (
            <motion.div
              key="scanning"
              initial={{ opacity: 0, scale: 0.96, filter: "blur(8px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, scale: 1.04, filter: "blur(12px)" }}
              transition={{ duration: 0.16, ease: "easeInOut" }}
            >
              <ScanningPanel originalImage={originalImage} onFirstPassComplete={finishScanPass} />
            </motion.div>
          )}

          {stage === "results" && (
            <motion.div
              key="results"
              ref={trackResultsMount}
              initial={{ opacity: 0, y: 50, scale: 0.98, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -40, scale: 0.95, filter: "blur(12px)" }}
              className="space-y-12"
              transition={{ duration: 0.26, ease: "easeInOut" }}
            >
              <ResultsPanel
                result={partial as PartialAnalysis}
                onReset={handleReset}
                insightsLoading={insightsLoading}
                originalImage={originalImage}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="w-full py-8 text-center text-muted-foreground font-sans text-sm border-t border-border/30 mt-20 relative z-10 bg-background/80 backdrop-blur-md">
        <p className="flex items-center justify-center gap-2 font-semibold">
          <span>CardioVisionAI</span>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>Retinal Analysis &amp; Exploratory Cardiovascular Associations</span>
        </p>
      </footer>
    </div>
  );
}
