import { useState } from "react";
import { motion, AnimatePresence, Variants } from "framer-motion";
import { Stethoscope, Activity, Lightbulb, Volume2, Square, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { FormattedText } from "@/components/ui/formatted-text";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface MedicalInsightsProps {
  explanation: string | undefined;
  cardioLink: string | undefined;
  advice: string | undefined;
  insightsLoading: boolean;
  cardVariants: Variants;
}

type TabId = "clinical" | "cardio" | "advice";

export function MedicalInsights({
  explanation,
  cardioLink,
  advice,
  insightsLoading,
  cardVariants
}: MedicalInsightsProps) {
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<TabId>("clinical");

  const tabs = [
    { 
      id: "clinical" as TabId, 
      icon: Stethoscope, 
      label: "Retinal interpretation", 
      color: "text-primary", bg: "bg-primary/20", borderColor: "border-primary" 
    },
    { 
      id: "cardio" as TabId, 
      icon: Activity, 
      label: "CVD associations", 
      color: "text-secondary", bg: "bg-secondary/20", borderColor: "border-secondary" 
    },
    { 
      id: "advice" as TabId, 
      icon: Lightbulb, 
      label: "Suggested follow-up", 
      color: "text-white", bg: "bg-white/20", borderColor: "border-white/50" 
    },
  ];

  const getTabContent = () => {
    switch (activeTab) {
      case "clinical": return { text: explanation, id: "clinicalAnalysis" };
      case "cardio": return { text: cardioLink, id: "cardioLink" };
      case "advice": return { text: advice, id: "advice" };
    }
  };

  const activeContent = getTabContent();
  const activeTabConfig = tabs.find(t => t.id === activeTab)!;

  return (
    <motion.div
      layout
      variants={cardVariants}
      className={cn(
        "bg-white/5 p-6 rounded-[2rem] border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.2)] backdrop-blur-md flex flex-col transition-all duration-500 hover:scale-[1.01] hover:shadow-[0_15px_40px_rgba(0,0,0,0.4)]",
        lang === "ar" ? `border-r-4 ${activeTabConfig.borderColor}` : `border-l-4 ${activeTabConfig.borderColor}`
      )}
    >
      <p className="text-xs text-white/60 mb-4">Research explanations interpret supplied model outputs. Experimental CVD associations do not establish early disease detection or future risk.</p>
      {/* Tab Headers */}
      <motion.div layout className="flex flex-wrap items-center gap-2 mb-6 bg-black/20 p-1.5 rounded-2xl w-fit">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all relative overflow-hidden",
                isActive ? "text-white shadow-lg" : "text-white/40 hover:text-white/80 hover:bg-white/5"
              )}
            >
              {isActive && (
                <motion.div
                  layoutId="activeTabIndicator"
                  className={cn("absolute inset-0 z-0", tab.bg, "opacity-40")}
                  initial={false}
                  transition={{ type: "spring", stiffness: 300, damping: 30 }}
                />
              )}
              <Icon className={cn("w-4 h-4 relative z-10", isActive ? tab.color : "")} />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </motion.div>

      {/* Header Actions */}
      <motion.div layout className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-3">
          {insightsLoading && (
            <span className="text-xs font-sans font-semibold tracking-widest text-white/50 px-3 py-1 bg-white/5 rounded-full">
              <Loader2 className="w-3 h-3 inline-block animate-spin mr-2" />
              GENERATING INSIGHTS…
            </span>
          )}
        </div>
      </motion.div>

      {/* Tab Content */}
      <motion.div layout className="bg-black/10 rounded-2xl p-5 border border-white/5">
        <AnimatePresence mode="wait">
          {insightsLoading && !activeContent.text ? (
            <motion.div key={`skeleton-${activeTab}`} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}>
              <Skeleton lines={activeTab === "advice" ? 2 : 4} />
            </motion.div>
          ) : (
            <motion.div key={`content-${activeTab}`} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.3 }}>
              <FormattedText text={activeContent.text || "Explanation unavailable"} loading={insightsLoading} />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
