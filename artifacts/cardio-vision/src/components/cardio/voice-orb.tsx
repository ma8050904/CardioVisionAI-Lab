import { motion } from "framer-motion";
import { Phone, PhoneOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface VoiceOrbProps {
  state: "idle" | "connecting" | "listening" | "speaking" | "error";
  onClick: () => void;
  disabled?: boolean;
}

export function VoiceOrb({ state, onClick, disabled = false }: VoiceOrbProps) {
  // Map states to color palettes for gradient/glow and rings
  const getColors = () => {
    switch (state) {
      case "connecting":
        return {
          bg: "from-amber-500 to-yellow-400",
          glow: "rgba(245, 158, 11, 0.4)",
          ringColor: "border-amber-400/30",
          accent: "text-amber-100",
        };
      case "listening":
        return {
          bg: "from-emerald-500 to-teal-400",
          glow: "rgba(16, 185, 129, 0.5)",
          ringColor: "border-emerald-400/40",
          accent: "text-emerald-100",
        };
      case "speaking":
        return {
          bg: "from-cyan-500 to-sky-400",
          glow: "rgba(6, 182, 212, 0.6)",
          ringColor: "border-cyan-400/45",
          accent: "text-cyan-100",
        };
      case "error":
        return {
          bg: "from-rose-600 to-red-500",
          glow: "rgba(239, 68, 68, 0.5)",
          ringColor: "border-red-400/40",
          accent: "text-rose-100",
        };
      case "idle":
      default:
        return {
          bg: "from-[#1A87C5] to-[#2563EB]",
          glow: "rgba(37, 99, 235, 0.35)",
          ringColor: "border-[#1A87C5]/30",
          accent: "text-blue-100",
        };
    }
  };

  const colors = getColors();
  const isActive = state === "listening" || state === "speaking";

  return (
    <div className="relative flex items-center justify-center w-40 h-40 select-none">
      {/* Ripple Rings - Active States Only */}
      {isActive && (
        <>
          {[1.2, 1.6, 2.0].map((scale, i) => (
            <motion.div
              key={i}
              className={cn("absolute rounded-full border-2", colors.ringColor)}
              style={{
                width: 112,
                height: 112,
              }}
              animate={{
                scale: [1, scale],
                opacity: [0.8, 0],
              }}
              transition={{
                repeat: Infinity,
                duration: 2.5,
                delay: i * 0.8,
                ease: "easeOut",
              }}
            />
          ))}
        </>
      )}

      {/* Gentle Breathing Ring - Always Present */}
      <motion.div
        className="absolute rounded-full"
        style={{
          width: 128,
          height: 128,
          background: `radial-gradient(circle, ${colors.glow} 0%, transparent 70%)`,
        }}
        animate={{
          scale: isActive ? [1, 1.15, 1] : [1, 1.05, 1],
          opacity: isActive ? [0.6, 0.9, 0.6] : [0.4, 0.7, 0.4],
        }}
        transition={{
          repeat: Infinity,
          duration: isActive ? 2 : 4,
          ease: "easeInOut",
        }}
      />

      {/* Main Interactive Orb */}
      <motion.button
        onClick={onClick}
        disabled={disabled || state === "connecting"}
        className={cn(
          "relative z-10 w-28 h-28 rounded-full flex flex-col items-center justify-center bg-gradient-to-br transition-all duration-300 shadow-2xl overflow-hidden group border border-white/20",
          colors.bg
        )}
        style={{
          boxShadow: `0 0 35px ${colors.glow}, inset 0 2px 10px rgba(255,255,255,0.4)`,
        }}
        whileHover={{ scale: disabled ? 1 : 1.06 }}
        whileTap={{ scale: disabled ? 1 : 0.96 }}
      >
        {/* Shimmer Effect */}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-[shimmer_2s_infinite] pointer-events-none" />

        {/* State Indicators */}
        {state === "connecting" ? (
          <Loader2 className="w-10 h-10 text-white animate-spin" />
        ) : state === "idle" || state === "error" ? (
          <Phone className="w-10 h-10 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.2)]" />
        ) : (
          <PhoneOff className="w-10 h-10 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.2)] animate-pulse" />
        )}

        {/* Bouncing Sound Wave Bars inside Orb (under the icon) */}
        {isActive && (
          <div className="absolute bottom-4 flex items-end justify-center gap-1.5 h-6 w-full">
            {[0, 1, 2, 3, 4].map((i) => {
              const heights = [10, 18, 24, 16, 12];
              const durations = [0.6, 0.5, 0.7, 0.4, 0.8];
              return (
                <motion.span
                  key={i}
                  className="w-1 bg-white rounded-full opacity-85"
                  style={{
                    height: heights[i],
                    transformOrigin: "bottom",
                  }}
                  animate={{
                    scaleY: [0.3, 1.2, 0.3],
                  }}
                  transition={{
                    repeat: Infinity,
                    duration: durations[i],
                    delay: i * 0.1,
                    ease: "easeInOut",
                  }}
                />
              );
            })}
          </div>
        )}
      </motion.button>
    </div>
  );
}
