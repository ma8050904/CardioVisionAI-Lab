import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface AnimatedECGProps {
  className?: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function AnimatedECG({
  className,
  size = 24,
  color = "currentColor",
  strokeWidth = 2,
}: AnimatedECGProps) {
  return (
    <motion.svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("text-primary drop-shadow-md", className)}
      initial="hidden"
      animate="visible"
    >
      {/* 
        This is an approximation of the waveform.path.ecg SF Symbol.
        Framer Motion's pathLength makes it draw itself smoothly!
      */}
      <motion.path
        d="M 10,50 L 30,50 L 40,20 L 55,80 L 70,50 L 90,50"
        variants={{
          hidden: { pathLength: 0, opacity: 0 },
          visible: {
            pathLength: 1,
            opacity: 1,
            transition: {
              pathLength: { type: "spring", duration: 1.5, bounce: 0, repeat: Infinity, repeatType: "loop", repeatDelay: 0.5 },
              opacity: { duration: 0.1 }
            }
          }
        }}
      />
    </motion.svg>
  );
}
