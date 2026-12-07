import { motion } from "framer-motion";
import { Heart } from "lucide-react";
import { WaveformPathEcgIcon } from "@/components/icons/SFIcons";
import { useLanguage } from "@/lib/language-context";

export function Hero() {
  const { t } = useLanguage();

  return (
    <div className="relative overflow-hidden w-full py-24 flex flex-col items-center justify-center border-b border-white/15">

      <img
        src={`${import.meta.env.BASE_URL}images/hero-bg.png`}
        className="absolute inset-0 w-full h-full object-cover opacity-10 mix-blend-overlay"
        alt="Medical abstract"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/5 to-black/20" />

      <motion.div
        className="relative z-10 flex flex-col items-center text-center"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      >
        {/* Logo circle */}
        <div className="relative w-28 h-28 mb-8 rounded-full p-[2px] bg-gradient-to-br from-white/60 via-primary/40 to-secondary/50 shadow-[0_0_40px_rgba(255,255,255,0.25)] group hover:shadow-[0_0_60px_rgba(255,255,255,0.35)] transition-all duration-500">
          <div className="w-full h-full rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center">
            <motion.div
              animate={{ scale: [1, 1.15, 1] }}
              transition={{ repeat: Infinity, duration: 1.4, ease: "easeInOut" }}
            >
              <Heart className="w-14 h-14 drop-shadow-[0_0_12px_rgba(255,255,255,0.8)]" style={{ color: "white", fill: "white" }} strokeWidth={1.5} />
            </motion.div>
          </div>
          {/* Animated orbital ring */}
          <motion.div
            className="absolute -inset-2 rounded-full border border-white/25 border-t-white/70"
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 8, ease: "linear" }}
          />
        </div>

        <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white via-primary to-secondary drop-shadow-[0_2px_20px_rgba(0,100,200,0.5)] font-display">
          {t("heroTitle")}
        </h1>

        <div className="flex items-center gap-3 mt-6">
          <WaveformPathEcgIcon className="text-white/70 w-6 h-6 animate-pulse" />
          <p className="text-xl md:text-2xl font-sans text-white/90 max-w-2xl px-4 font-semibold drop-shadow-[0_1px_8px_rgba(0,60,120,0.6)]">
            Retinal analysis and exploratory cardiovascular associations
          </p>
          <WaveformPathEcgIcon className="text-white/70 w-6 h-6 animate-pulse" />
        </div>


      </motion.div>
    </div>
  );
}
