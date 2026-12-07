import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Camera, CheckCircle2, Wifi, WifiOff, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export type RetinaScopeState = "ready" | "connected" | "received" | "preparing" | "prepared" | "analyzing" | "completed" | "failed" | "disconnected";

interface RetinaScopeConnectionBadgeProps {
  state: RetinaScopeState;
  captureId?: string | null;
  className?: string;
}

export function RetinaScopeConnectionBadge({
  state,
  captureId,
  className,
}: RetinaScopeConnectionBadgeProps) {
  const isReceived = state === "received" || state === "preparing" || state === "prepared";
  const isAnalyzing = state === "analyzing";
  const isReady = state === "ready";
  const isConnected = state === "connected";

  const getStatusDisplay = () => {
    if (isAnalyzing) {
      return {
        label: "RetinaScope: Processing Capture...",
        sublabel: captureId ? `Capture ID: ${captureId.slice(0, 16)}` : "Analyzing retinal frame",
        icon: RefreshCw,
        iconClass: "text-cyan-400 animate-spin",
        badgeClass: "bg-cyan-950/60 border-cyan-500/40 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.25)]",
        dotClass: "bg-cyan-400 animate-ping",
      };
    }
    if (isReceived) {
      return {
        label: "Image Received",
        sublabel: captureId ? `ID: ${captureId.slice(0, 16)}` : "High-resolution fundus received",
        icon: Camera,
        iconClass: "text-blue-400 animate-pulse",
        badgeClass: "bg-blue-950/60 border-blue-500/40 text-blue-200 shadow-[0_0_15px_rgba(59,130,246,0.25)]",
        dotClass: "bg-blue-400 animate-pulse",
      };
    }
    if (isReady) {
      return {
        label: "Ready for Capture",
        sublabel: "RetinaScope connected · Automatic mDNS discovery active",
        icon: Wifi,
        iconClass: "text-emerald-400",
        badgeClass: "bg-emerald-950/40 border-emerald-500/30 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.15)]",
        dotClass: "bg-emerald-400 animate-pulse",
      };
    }
    if (isConnected) {
      return {
        label: "RetinaScope Connected",
        sublabel: "Smartphone linked · Standby",
        icon: Wifi,
        iconClass: "text-emerald-400",
        badgeClass: "bg-emerald-950/40 border-emerald-500/30 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.15)]",
        dotClass: "bg-emerald-400 animate-pulse",
      };
    }
    return {
      label: "RetinaScope Disconnected",
      sublabel: "Listening for local network device advertisement",
      icon: WifiOff,
      iconClass: "text-slate-400",
      badgeClass: "bg-slate-900/40 border-slate-700/30 text-slate-400",
      dotClass: "bg-slate-500",
    };
  };

  const status = getStatusDisplay();
  const Icon = status.icon;

  return (
    <div className={cn("flex items-center justify-center w-full py-2", className)}>
      <motion.div
        layout
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.3 }}
        className={cn(
          "flex items-center gap-3 px-4 py-2 rounded-full border backdrop-blur-md transition-all duration-300",
          status.badgeClass
        )}
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className={cn("absolute inline-flex h-full w-full rounded-full opacity-75", status.dotClass)} />
          <span className={cn("relative inline-flex rounded-full h-2.5 w-2.5", status.dotClass)} />
        </span>

        <Icon className={cn("w-4 h-4 shrink-0", status.iconClass)} />

        <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2 text-xs">
          <span className="font-semibold tracking-wide">{status.label}</span>
          <span className="hidden sm:inline opacity-40">|</span>
          <span className="text-[11px] opacity-75">{status.sublabel}</span>
        </div>
      </motion.div>
    </div>
  );
}
