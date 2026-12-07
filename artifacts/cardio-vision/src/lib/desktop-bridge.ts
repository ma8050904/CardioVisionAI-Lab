export interface DesktopRuntimeInfo {
  runtime: "tauri-v2";
  runtime_id: string;
  packaged: boolean;
  api_port: number;
  ml_port: number;
  frontend_port: number;
  api_pid: number | null;
  ml_pid: number | null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

async function tauriInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

/**
 * Triggers native macOS Print / Save as PDF inside Tauri WKWebView (where
 * browser `window.print()` is a no-op by default), falling back to standard
 * `window.print()` in regular browsers and Electron.
 */
export async function printDocument(): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await tauriInvoke<void>("print_report");
      return;
    } catch (error) {
      console.warn("[DesktopBridge] Tauri print_report failed, falling back to window.print():", error);
    }
  }
  if (typeof window !== "undefined" && typeof window.print === "function") {
    window.print();
  }
}

/**
 * Copies text to clipboard with native macOS `pbcopy` fallback for WKWebView
 * contexts where WebKit denies `navigator.clipboard.writeText`.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to Tauri / legacy fallback
    }
  }

  if (isTauriRuntime()) {
    try {
      await tauriInvoke<void>("copy_text", { text });
      return true;
    } catch (error) {
      console.warn("[DesktopBridge] Tauri copy_text failed:", error);
    }
  }

  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await tauriInvoke<DesktopRuntimeInfo | null>("get_runtime_info");
  } catch {
    return null;
  }
}
