import { cn } from "@/lib/utils";

export function FormattedText({ text, loading }: { text: string | string[]; loading?: boolean }) {
  if (!text) return null;
  
  let lines: string[] = [];
  if (Array.isArray(text)) {
    lines = text.map(t => `- ${t}`);
  } else {
    try {
      if (typeof text === 'string' && text.trim().startsWith('[') && text.trim().endsWith(']')) {
        const sanitized = text.replace(/'/g, '"');
        const parsed = JSON.parse(sanitized);
        if (Array.isArray(parsed)) {
          lines = parsed.map(t => `- ${t}`);
        } else {
          lines = text.split("\n");
        }
      } else {
        lines = text.split("\n");
      }
    } catch (e) {
      // In case the JSON.parse fails, just split by newline
      lines = text.split("\n");
    }
  }
  
  return (
    <div className="space-y-3">
      {lines.map((line, i) => {
        if (!line.trim()) return null;
        
        let content = line;
        let isBullet = false;
        let isNumbered = false;
        
        // Detect bullet
        if (content.startsWith("* ") || content.startsWith("- ")) {
          isBullet = true;
          content = content.slice(2);
        }
        
        // Detect numbered list "1. ", "2. ", etc.
        const numMatch = content.match(/^(\d+\.\s)(.*)/);
        if (numMatch) {
          isNumbered = true;
          content = numMatch[2];
        }
        
        const parts = content.split(/(\*\*.*?\*\*)/g);
        
        return (
          <div key={i} className={cn("text-white leading-[1.8] text-base md:text-[17px] font-medium", (isBullet || isNumbered) ? "flex gap-2" : "")}>
            {isBullet && <span className="text-white/40 select-none mt-1 font-bold">•</span>}
            {isNumbered && <span className="text-white/60 select-none font-bold whitespace-nowrap">{numMatch![1]}</span>}
            <div>
              {parts.map((part, j) => {
                if (part.startsWith("**") && part.endsWith("**")) {
                  return <strong key={j} className="font-bold text-white">{part.slice(2, -2)}</strong>;
                }
                return <span key={j}>{part}</span>;
              })}
              {loading && i === lines.length - 1 && (
                <span className="inline-block w-[3px] h-[1em] bg-current animate-pulse ml-1.5 align-middle rounded-full opacity-70" />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
