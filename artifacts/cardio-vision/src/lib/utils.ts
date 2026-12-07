import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1]);
    };
    reader.onerror = (error) => reject(error);
  });
};

export const getApiUrl = (): string => {
  // If running locally (Vite dev 5173, Electron desktop 8083, or direct Express),
  // always use relative path "" so the local server proxies /api requests properly.
  if (
    typeof window !== "undefined" &&
    (["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) ||
      window.location.protocol === "file:")
  ) {
    return "";
  }
  const saved = typeof window !== "undefined" ? localStorage.getItem("CARDIO_API_SERVER_URL") : null;
  if (saved && (saved.startsWith("http://") || saved.startsWith("https://"))) {
    return saved;
  }
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl && (envUrl.startsWith("http://") || envUrl.startsWith("https://"))) {
    return envUrl;
  }
  return "";
};
