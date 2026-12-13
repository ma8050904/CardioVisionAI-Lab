import { useState, useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster, toast } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Home from "@/pages/home";
import ReportPage from "@/pages/report";
import NotFound from "@/pages/not-found";
import { LanguageProvider, useLanguage } from "@/lib/language-context";
import { getApiUrl } from "@/lib/utils";
import { setBaseUrl } from "@workspace/api-client-react";
import { Settings, Check, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { CinematicIntro } from "@/components/cardio/cinematic-intro";

// Configure setBaseUrl immediately if already saved in localStorage
if (typeof window !== "undefined") {
  const savedUrl = getApiUrl();
  if (savedUrl) {
    try {
      setBaseUrl(savedUrl);
    } catch (e) {
      console.error("Failed to set initial base URL:", e);
    }
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/report/:id" component={ReportPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function ToasterWithLanguage() {
  const { lang } = useLanguage();
  return (
    <Toaster 
      theme="dark" 
      richColors 
      position="top-center" 
      toastOptions={{
        style: { 
          fontFamily: lang === "ar" ? 'var(--font-arabic), sans-serif' : 'Inter, sans-serif', 
          direction: lang === "ar" ? 'rtl' : 'ltr' 
        }
      }}
    />
  );
}

function MobileSettingsOverlay() {
  const { lang } = useLanguage();
  const [showModal, setShowModal] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [error, setError] = useState("");
  const isCapacitor = typeof window !== "undefined" && !!(window as any).Capacitor;

  useEffect(() => {
    const savedUrl = getApiUrl();
    if (savedUrl) {
      setServerUrl(savedUrl);
    } else if (isCapacitor) {
      setShowModal(true);
    }
  }, [isCapacitor]);

  const handleSave = () => {
    if (!serverUrl.trim()) {
      setError("Please enter a server URL");
      return;
    }
    
    try {
      const parsed = new URL(serverUrl);
      
      if (!["http:", "https:"].includes(parsed.protocol)) {
        toast.error("Error", { description: "Only HTTP/HTTPS URLs are allowed" });
        return;
      }
      
      const hostname = parsed.hostname.toLowerCase();
      const blocked = ["169.254.169.254", "metadata.google", "localhost"];
      if (blocked.some(b => hostname.includes(b)) && !hostname.startsWith("localhost")) {
        toast.error("Error", { description: "This URL is not allowed" });
        return;
      }
      
      localStorage.setItem("CARDIO_API_SERVER_URL", parsed.origin);
      setBaseUrl(parsed.origin);
      setError("");
      setShowModal(false);
      window.location.reload(); // Reload to apply new configurations cleanly to queries
    } catch (e) {
      setError("Invalid server URL. It must start with http:// or https://");
    }
  };

  if (!isCapacitor) return null;

  return (
    <>
      {/* Floating Settings Gear Button */}
      <button
        onClick={() => setShowModal(true)}
        className="fixed bottom-6 right-6 z-50 p-4 rounded-full bg-slate-900/90 border border-white/10 text-cyan-400 backdrop-blur-md shadow-[0_0_25px_rgba(6,182,212,0.35)] active:scale-95 transition-all"
        aria-label="Server Settings"
      >
        <Settings className="w-6 h-6 animate-[spin_8s_linear_infinite]" />
      </button>

      {/* Settings Modal Overlay */}
      <AnimatePresence>
        {showModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.9, y: 15, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, y: 15, opacity: 0 }}
              transition={{ type: "spring", duration: 0.4 }}
              className="w-full max-w-md p-6 rounded-3xl bg-slate-950/90 border border-slate-800 shadow-[0_0_50px_rgba(6,182,212,0.2)] flex flex-col gap-5 text-slate-100"
            >
              <div className="flex flex-col gap-2 text-center">
                <h2 className="text-xl font-bold tracking-tight bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
                  Cardio Vision Server Settings
                </h2>
                <p className="text-sm text-slate-400">
                  Enter the API server URL (e.g. your Mac's IP address on the local network or a cloud URL)
                </p>
              </div>

              <div className="flex flex-col gap-2 text-left" dir="ltr">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Server API URL
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://192.168.1.15:8080"
                  className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 outline-none text-sm font-mono tracking-wide transition-all"
                />
                {error && (
                  <div className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              <div className="flex gap-3 mt-2">
                <button
                  onClick={handleSave}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 active:scale-98 text-sm font-semibold text-white shadow-lg shadow-cyan-500/25 flex items-center justify-center gap-2 transition-all"
                >
                  <Check className="w-4 h-4" />
                  <span>Save & Connect</span>
                </button>
                
                {getApiUrl() && (
                  <button
                    onClick={() => setShowModal(false)}
                    className="px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800/80 active:scale-98 text-sm text-slate-400 transition-all"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <TooltipProvider>
          <div
            data-tauri-drag-region
            className="fixed top-0 left-0 right-0 h-9 z-40 no-print print:hidden"
          />
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <ToasterWithLanguage />
          <MobileSettingsOverlay />
        </TooltipProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;

