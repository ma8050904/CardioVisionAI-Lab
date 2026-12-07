import { useEffect } from "react";
import { motion } from "framer-motion";
import { Cpu } from "lucide-react";

const scanPassSeconds = 0.5;

export function ScanningPanel({ originalImage, onFirstPassComplete }: {
  originalImage: string | null;
  onFirstPassComplete: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onFirstPassComplete, scanPassSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [onFirstPassComplete]);

  const step = 0;
  const steps = [{ label: "Waiting for the research model response...", icon: Cpu }];

  return (
    <div className="w-full max-w-2xl mx-auto pt-8 pb-16 px-4">
      <div className="bg-card/70 backdrop-blur-xl rounded-[2.5rem] p-10 border border-white/20 shadow-[0_8px_32px_rgba(0,40,80,0.3)] flex flex-col items-center text-center">
        {/* Holographic retina scanning target */}
        <div className="relative w-64 h-64 mb-8 rounded-2xl overflow-hidden border-2 border-white/30 shadow-[0_0_30px_rgba(0,100,200,0.3)] bg-black/40 flex items-center justify-center">
          {originalImage && (
            <img src={`data:image/jpeg;base64,${originalImage}`} className="w-full h-full object-cover opacity-60" alt="Scanning..." />
          )}
          {/* Laser scanning line */}
          <motion.div 
            className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_15px_#22d3ee,0_0_5px_#22d3ee]"
            animate={{ top: ["0%", "100%"] }}
            transition={{ repeat: Infinity, repeatType: "reverse", duration: scanPassSeconds, ease: "linear" }}
          />
          {/* Reticle grid */}
          <div className="absolute inset-4 rounded-full border border-dashed border-cyan-400/35 animate-spin" style={{ animationDuration: '12s' }} />
          <div className="absolute inset-10 rounded-full border border-dotted border-cyan-400/25 animate-spin" style={{ animationDuration: '8s', animationDirection: 'reverse' }} />
          
          {/* Corner borders */}
          <div className="absolute w-8 h-8 border-t-2 border-l-2 border-cyan-400 top-4 left-4" />
          <div className="absolute w-8 h-8 border-t-2 border-r-2 border-cyan-400 top-4 right-4" />
          <div className="absolute w-8 h-8 border-b-2 border-l-2 border-cyan-400 bottom-4 left-4" />
          <div className="absolute w-8 h-8 border-b-2 border-r-2 border-cyan-400 bottom-4 right-4" />
        </div>

        {/* Scanning Header */}
        <h3 className="text-2xl font-bold text-white mb-6 flex items-center gap-3 font-sans">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
          Running AI analysis...
        </h3>

        {/* Steps checklists */}
        <div className="w-full max-w-md space-y-3">
          {steps.map((s, i) => {
            const isCompleted = step > i;
            const isCurrent = step === i;
            const Icon = s.icon;
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: isCompleted || isCurrent ? 1 : 0.25, x: 0 }}
                className={`flex items-center gap-4 px-5 py-3.5 rounded-xl border transition-all duration-300 ${
                  isCompleted 
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" 
                    : isCurrent 
                    ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300 shadow-[0_0_15px_rgba(34,211,238,0.1)]" 
                    : "bg-white/5 border-white/10 text-white/50"
                }`}
              >
                <div className={`p-1.5 rounded-lg ${isCompleted ? "bg-emerald-500/20" : isCurrent ? "bg-cyan-500/20 animate-pulse" : "bg-white/5"}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-sm font-semibold font-sans">
                  {s.label}
                </span>
                {isCompleted && (
                  <span className="ml-auto font-sans text-xs bg-emerald-500/25 px-2 py-0.5 rounded-full text-emerald-300 uppercase tracking-widest">
                    DONE
                  </span>
                )}
                {isCurrent && (
                  <span className="ml-auto font-sans text-xs bg-cyan-500/25 px-2 py-0.5 rounded-full text-cyan-300 animate-pulse">
                    RUNNING...
                  </span>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
