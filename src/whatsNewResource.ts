import { invoke, isTauri } from "@tauri-apps/api/core";
import type { ReleaseNotes } from "./whatsNew";

let pendingPreload: { version: string; promise: Promise<ReleaseNotes> } | null = null;

export function preloadWhatsNewRelease(version: string) {
  if (!isTauri() || !version) return;
  if (pendingPreload?.version === version) return;
  const promise = invoke<ReleaseNotes>("fetch_whats_new_release", { version });
  pendingPreload = { version, promise };
  promise.catch(() => {
    if (pendingPreload?.promise === promise) pendingPreload = null;
  });
}

export function requestWhatsNewRelease(version: string): Promise<ReleaseNotes> {
  if (!isTauri()) return Promise.reject(new Error("What's New details require the desktop app"));
  if (pendingPreload?.version === version) {
    const preload = pendingPreload;
    pendingPreload = null;
    return preload.promise;
  }
  return invoke<ReleaseNotes>("fetch_whats_new_release", { version });
}
