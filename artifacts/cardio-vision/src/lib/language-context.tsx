import React, { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { translations, type Language } from "./translations";

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: keyof typeof translations.ar) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    return "en";
  });

  const setLang = (newLang: Language) => {
    setLangState("en");
    if (typeof window !== "undefined") {
      localStorage.setItem("cardio_vision_lang", "en");
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.dir = "ltr";
      document.documentElement.lang = "en";
      document.body.style.fontFamily = "Inter, sans-serif";
      document.body.style.direction = "ltr";
    }
  }, [lang]);

  const t = React.useCallback((key: keyof typeof translations.en): string => {
    return translations["en"][key] || String(key);
  }, []);

  const value = React.useMemo(() => ({ lang, setLang, t }), [lang, t]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}
