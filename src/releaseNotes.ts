import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Language } from "./appearance";

export type ReleaseNotesEntry = { version: string; notes: string | null };
export type ReleaseNotesRequest = {
  previousVersion: string | null;
  currentVersion: string;
  manifestVersions: string[];
};

let pendingPreload: { key: string; promise: Promise<ReleaseNotesEntry[]> } | null = null;

function releaseNotesKey(request: ReleaseNotesRequest) {
  return JSON.stringify([request.previousVersion, request.currentVersion, request.manifestVersions]);
}

// Start fetching as soon as the update is known, before the dialog or its final
// page is opened. A failed preload is discarded so the dialog can retry normally.
export function preloadReleaseNotes(request: ReleaseNotesRequest) {
  if (!isTauri()) return;
  const key = releaseNotesKey(request);
  if (pendingPreload?.key === key) return;
  const promise = invoke<ReleaseNotesEntry[]>("fetch_release_notes", request);
  pendingPreload = { key, promise };
  promise.catch(() => {
    if (pendingPreload?.promise === promise) pendingPreload = null;
  });
}

export function requestReleaseNotes(request: ReleaseNotesRequest): Promise<ReleaseNotesEntry[]> {
  if (!isTauri()) return Promise.reject(new Error("Release notes require the desktop app"));
  const key = releaseNotesKey(request);
  if (pendingPreload?.key === key) {
    const preload = pendingPreload;
    pendingPreload = null;
    return preload.promise;
  }
  return invoke<ReleaseNotesEntry[]>("fetch_release_notes", request);
}

const languageHeadings: Record<Language, RegExp> = {
  zh: /^(简体中文|中文)$/,
  en: /^English$/i,
};

function stripLeadingTitle(markdown: string) {
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const lines = normalized.split("\n");
  if (lines[0]?.trim().startsWith("# ")) return lines.slice(1).join("\n").trim();
  return normalized;
}

// The published notes contain both interface languages under level-two headings.
// Only the section matching the current application language is displayed.
export function localizedReleaseNotes(markdown: string, language: Language): string {
  const lines = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const headingPattern = /^(#{1,6})\s+(.+?)\s*$/;
  const headings = lines.flatMap((line, index) => {
    const match = headingPattern.exec(line.trim());
    return match ? [{ index, level: match[1].length, text: match[2].trim() }] : [];
  });
  const target = headings.find((heading) => languageHeadings[language].test(heading.text));
  if (!target) return stripLeadingTitle(markdown);
  const nextHeading = headings.find((heading) => heading.index > target.index && heading.level <= target.level);
  const section = lines.slice(target.index + 1, nextHeading?.index ?? lines.length).join("\n").trim();
  return section || stripLeadingTitle(markdown);
}
