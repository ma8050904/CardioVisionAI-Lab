import React, { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLanguage } from "@/lib/language-context";

interface CinematicIntroProps {
  onComplete?: () => void;
}

/**
 * CardioVisionAI — Cinematic Human-Eye Intro
 *
 * Sequence:
 * 0.00 - 0.45s: Pure obsidian darkness -> subtle eye silhouette
 * 0.45 - 1.20s: Macro eye emerges from shadows, camera begins dolly push
 * 1.20 - 2.15s: Forward push toward iris, iris fibers expand
 * 2.15 - 2.75s: Pupil aperture expands to envelope frame
 * 2.75 - 3.40s: Passing through pupil -> retinal fundus resolves
 * 3.40 - 4.00s: Stable high-definition retinal vascular arcades
 * ~4.00s: Black veil closes smoothly (1.05s cinematic easing)
 * -> Application interface smoothly revealed around the retinal focal center
 */
export function CinematicIntro({ onComplete }: CinematicIntroProps) {
  const { lang } = useLanguage();
  const [stage, setStage] = useState<"playing" | "veiling" | "hidden">("playing");
  const [mediaFailed, setMediaFailed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const veilTriggeredRef = useRef(false);

  // Check if returning user or force replay
  const [shouldShow, setShouldShow] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("intro") === "1" || urlParams.get("replay") === "1") {
      return true;
    }
    const hasSeen = sessionStorage.getItem("cardiovision_intro_seen");
    return !hasSeen;
  });

  // Check prefers-reduced-motion
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mediaQuery.matches);

    const listener = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener("change", listener);
    return () => mediaQuery.removeEventListener("change", listener);
  }, []);

  // Listen to manual replay events
  useEffect(() => {
    const handleReplay = () => {
      veilTriggeredRef.current = false;
      setStage("playing");
      setShouldShow(true);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
        void videoRef.current.play().catch(() => {});
      }
    };

    window.addEventListener("cardiovision:replay-intro", handleReplay);
    return () => window.removeEventListener("cardiovision:replay-intro", handleReplay);
  }, []);

  // Trigger smooth closing black veil
  const triggerVeil = useCallback(() => {
    if (veilTriggeredRef.current) return;
    veilTriggeredRef.current = true;
    setStage("veiling");

    // Mark as seen in this session
    try {
      sessionStorage.setItem("cardiovision_intro_seen", "true");
    } catch {}
  }, []);

  // Handle skip with graceful black veil closure
  const handleSkip = useCallback(() => {
    triggerVeil();
  }, [triggerVeil]);

  // Video time tracking
  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    // At 3.8s of the 4.2s video, begin closing the black veil
    if (video.currentTime >= 3.75 && !veilTriggeredRef.current) {
      triggerVeil();
    }
  };

  const handleVideoEnded = () => {
    if (!veilTriggeredRef.current) {
      triggerVeil();
    }
  };

  // Video autoplay attempt & fallback
  useEffect(() => {
    if (!shouldShow || prefersReducedMotion) return;

    const video = videoRef.current;
    if (!video) return;

    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        // Autoplay policy prevented playback; wait for user tap or fallback
        const resumeOnUserAction = () => {
          if (videoRef.current && videoRef.current.paused) {
            void videoRef.current.play();
          }
          window.removeEventListener("pointerdown", resumeOnUserAction);
          window.removeEventListener("keydown", resumeOnUserAction);
        };
        window.addEventListener("pointerdown", resumeOnUserAction, { once: true });
        window.addEventListener("keydown", resumeOnUserAction, { once: true });
      });
    }

    // Safety timeout: if video hangs or fails to reach end, close veil at 5.0s
    const timeout = setTimeout(() => {
      if (!veilTriggeredRef.current) {
        triggerVeil();
      }
    }, 5000);

    return () => clearTimeout(timeout);
  }, [shouldShow, prefersReducedMotion, triggerVeil]);

  // Reduced motion handling
  useEffect(() => {
    if (!shouldShow || !prefersReducedMotion) return;

    // In reduced-motion mode: static eye (1.2s) -> smooth crossfade to retina (1.0s) -> veil
    const timer = setTimeout(() => {
      triggerVeil();
    }, 2400);

    return () => clearTimeout(timer);
  }, [shouldShow, prefersReducedMotion, triggerVeil]);

  if (!shouldShow || stage === "hidden") {
    return null;
  }

  const videoSrc = `${import.meta.env.BASE_URL}media/cinematic_eye_intro.mp4`;
  const posterSrc = `${import.meta.env.BASE_URL}media/eye_poster.jpg`;
  const retinaSrc = `${import.meta.env.BASE_URL}media/retina_poster.jpg`;

  return (
    <AnimatePresence
      onExitComplete={() => {
        setStage("hidden");
        onComplete?.();
      }}
    >
      <motion.div
        key="cinematic-intro-container"
        initial={{ opacity: 1 }}
        animate={{ opacity: stage === "veiling" ? 1 : 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
        className="fixed inset-0 z-[9999] bg-black overflow-hidden select-none pointer-events-auto"
        dir="ltr"
        aria-label="Application Cinematic Intro"
        role="dialog"
        aria-modal="true"
      >
        {/* Fullscreen Visual Container */}
        <div className="relative w-full h-full flex items-center justify-center bg-black">
          {!prefersReducedMotion && !mediaFailed ? (
            <video
              ref={videoRef}
              src={videoSrc}
              poster={posterSrc}
              muted
              autoPlay
              playsInline
              preload="auto"
              disablePictureInPicture
              onTimeUpdate={handleTimeUpdate}
              onEnded={handleVideoEnded}
              onError={() => setMediaFailed(true)}
              className="w-full h-full object-cover object-center pointer-events-none"
              style={{
                filter: "contrast(1.05) brightness(1.02)",
              }}
            />
          ) : (
            /* Reduced Motion / Graceful Fallback Mode */
            <div className="relative w-full h-full flex items-center justify-center bg-black">
              <motion.img
                src={posterSrc}
                alt="Human Eye Macro"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.8 }}
                className="w-full h-full object-cover object-center"
              />
              <motion.img
                src={retinaSrc}
                alt="Retinal Fundus"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1.2, duration: 1.0 }}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            </div>
          )}

          {/* Optical Vignette & Dark Frame */}
          <div className="absolute inset-0 bg-radial-gradient pointer-events-none mix-blend-multiply opacity-80" />

          {/* Subdued Brand Microcopy (Appears during the retinal phase) */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={stage === "playing" ? { opacity: [0, 0, 0.85, 0.85], y: [12, 12, 0, 0] } : { opacity: 0 }}
            transition={{ duration: 4.0, times: [0, 0.70, 0.88, 1.0], ease: "easeOut" }}
            className="absolute bottom-12 left-0 right-0 text-center pointer-events-none z-10 px-4"
          >
            <span className="font-display text-sm md:text-base tracking-[0.3em] uppercase text-white/90 font-bold block mb-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">
              CardioVisionAI
            </span>
            <span className="text-[11px] md:text-xs tracking-[0.18em] uppercase text-white/60 font-sans block drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)]">
              Retinal Intelligence for Cardiovascular Insight
            </span>
          </motion.div>

          {/* Minimalist Skip Button */}
          <motion.button
            onClick={handleSkip}
            initial={{ opacity: 0 }}
            animate={{ opacity: stage === "playing" ? 1 : 0 }}
            transition={{ delay: 0.4, duration: 0.5 }}
            className="absolute bottom-8 right-8 z-30 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-white/20 bg-black/40 hover:bg-black/70 hover:border-white/50 backdrop-blur-md text-[11px] font-mono tracking-[0.2em] uppercase text-white/80 hover:text-white transition-all shadow-lg active:scale-95 flex items-center gap-2 group cursor-pointer"
            aria-label="Skip Cinematic Intro"
          >
            <span>SKIP</span>
            <span className="text-white/50 group-hover:translate-x-0.5 transition-transform">➔</span>
          </motion.button>
        </div>

        {/* 
          BLACK VEIL LAYER
          Smooth 1.05s cinematic curtain closing over the scene before app reveal.
        */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: stage === "veiling" ? 1 : 0 }}
          transition={{ duration: 1.05, ease: [0.16, 1, 0.3, 1] }}
          onAnimationComplete={() => {
            if (stage === "veiling") {
              setStage("hidden");
              onComplete?.();
            }
          }}
          className="absolute inset-0 bg-[#060911] pointer-events-none z-20"
        />
      </motion.div>
    </AnimatePresence>
  );
}
