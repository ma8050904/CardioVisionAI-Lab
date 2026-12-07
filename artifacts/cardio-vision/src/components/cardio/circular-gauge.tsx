import { motion, useSpring, useTransform } from "framer-motion";
import { useEffect } from "react";

interface CircularGaugeProps {
  percentage: number;
}

export function CircularGauge({ percentage }: CircularGaugeProps) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percentage / 100) * circumference;

  // Color coding aligned with medical severity (CVD risk threshold)
  const color = percentage < 20 ? "#10b981" : percentage < 40 ? "#facc15" : percentage < 60 ? "#f97316" : "#ef4444";

  // Create a unique gradient ID based on color to prevent namespace conflicts
  const gradId = `gaugeGrad-${color.replace("#", "")}`;

  // Animate the number
  const springValue = useSpring(0, { duration: 1800, bounce: 0 });
  const displayValue = useTransform(springValue, (latest) => latest.toFixed(2));

  useEffect(() => {
    springValue.set(percentage);
  }, [percentage, springValue]);

  return (
    <div className="relative flex flex-col items-center justify-center w-40 h-40 group select-none">
      {/* High-visibility outer neon glow backdrop behind the gauge */}
      <div 
        className="absolute inset-5 rounded-full blur-xl opacity-35 transition-all duration-1000 group-hover:scale-110 pointer-events-none" 
        style={{ 
          backgroundColor: color,
          boxShadow: `0 0 30px ${color}`
        }} 
      />

      <svg className="w-full h-full transform -rotate-90 drop-shadow-2xl relative z-10" viewBox="0 0 100 100">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10b981" />
            <stop offset="50%" stopColor={percentage >= 30 ? "#facc15" : "#10b981"} />
            <stop offset="100%" stopColor={color} />
          </linearGradient>
        </defs>

        {/* Background circle track */}
        <circle 
          cx="50" 
          cy="50" 
          r={radius} 
          stroke="rgba(255, 255, 255, 0.08)" 
          strokeWidth="7" 
          fill="transparent" 
        />

        {/* Glowing Progress Arc */}
        <motion.circle 
          cx="50" 
          cy="50" 
          r={radius} 
          stroke={`url(#${gradId})`} 
          strokeWidth="8.5" 
          fill="transparent" 
          strokeDasharray={circumference} 
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.8, ease: "easeOut", delay: 0.1 }}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 12px ${color})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center mt-1 z-10">
        <div className="flex items-baseline justify-center gap-0.5" dir="ltr">
          {/* Glow percentage value - larger and higher text shadow */}
          <motion.span 
            className="text-4xl font-extrabold font-display tracking-tight transition-transform duration-300 group-hover:scale-105" 
            style={{ 
              color, 
              textShadow: `0 0 25px ${color}, 0 0 5px ${color}, 0 0 2px rgba(255, 255, 255, 0.9)` 
            }}
          >
            {displayValue}
          </motion.span>
          <span className="text-white/80 font-bold text-lg">%</span>
        </div>
      </div>
    </div>
  );
}
