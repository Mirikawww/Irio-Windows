import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowDown, Download } from "lucide-react";
import type { Language } from "./appearance";
import { readStoredUpdateChannel, updateChannelChangedEvent, type UpdateChannel } from "./updateChannel";
import {
  buildArtifactDownloadUrl,
  buildProgressFraction,
  buildSegmentFill,
  buildStageCount,
  buildStageIndex,
  buildStageLabel,
  buildStages,
  buildStatusDetail,
  buildStatusLabel,
  clampBuildProgress,
  isBuildActive,
} from "./buildStatus";
import type { WindowsBuildStatus } from "./buildStatus";
import "./BuildStatusIndicator.css";

const activeRefreshMs = 8000;
const idleRefreshMs = 60000;
const readyPromptDelayMs = 3000;
const downloadEventName = "windows-build-download";
const ringRadius = 5.5;

type DownloadState =
  | { kind: "idle" }
  | { kind: "downloading"; received: number; total: number | null }
  | { kind: "done"; path?: string }
  | { kind: "error"; message: string };

type DownloadEventPayload = {
  kind: "progress" | "done" | "error" | "cancelled";
  version: string;
  received: number;
  total: number | null;
  path?: string | null;
  message?: string | null;
};

// Steps the integer percentage by exactly +/-1 at a time; never skips integers.
function useSteppedDownloadPercent(target: number, active: boolean, reducedMotion: boolean) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!active) {
      if (value !== 0) setValue(0);
      return;
    }
    if (reducedMotion) {
      if (value !== target) setValue(target);
      return;
    }
    if (value === target) return;
    const timer = window.setTimeout(() => {
      setValue((prev) => {
        const diff = target - prev;
        if (diff === 0) return prev;
        return prev + (diff > 0 ? 1 : -1);
      });
    }, 24);
    return () => window.clearTimeout(timer);
  }, [value, target, active, reducedMotion]);
  return active ? value : 0;
}

function DownloadRing({ percent, className = "" }: { percent: number; className?: string }) {
  const pct = clampBuildProgress(percent);
  return (
    <svg className={`download-ring ${className}`.trim()} viewBox="0 0 16 16" aria-hidden="true">
      <circle className="download-ring-track" cx="8" cy="8" r={ringRadius} />
      <circle
        className="download-ring-arc"
        cx="8"
        cy="8"
        r={ringRadius}
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={100 - pct}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

async function openExternal(url: string) {
  if (!isTauri()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  try {
    await invoke("plugin:opener|open_url", { url });
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function BuildStatusIndicator({ language, reducedMotion }: { language: Language; reducedMotion: boolean }) {
  const [channel, setChannel] = useState<UpdateChannel>(() => readStoredUpdateChannel());
  const [build, setBuild] = useState<WindowsBuildStatus | null>(null);
  const [readyPrompt, setReadyPrompt] = useState(false);
  const [download, setDownload] = useState<DownloadState>({ kind: "idle" });
  const [actionError, setActionError] = useState("");
  const versionRef = useRef<string | null>(null);
  versionRef.current = build?.version ?? null;

  useEffect(() => {
    const onChannelChanged = (event: Event) => {
      const next = (event as CustomEvent<UpdateChannel>).detail;
      setChannel(next || readStoredUpdateChannel());
    };
    window.addEventListener(updateChannelChangedEvent, onChannelChanged);
    return () => window.removeEventListener(updateChannelChangedEvent, onChannelChanged);
  }, []);

  useEffect(() => {
    if (!isTauri()) {
      setBuild(null);
      return;
    }
    let active = true;
    let running = false;
    let timer: number | undefined;
    let latest: WindowsBuildStatus | null = null;

    const schedule = () => {
      window.clearTimeout(timer);
      const delay = channel === "nightly" && document.visibilityState === "visible" && latest && isBuildActive(latest.status)
        ? activeRefreshMs
        : idleRefreshMs;
      timer = window.setTimeout(() => { void refresh(); }, delay);
    };

    const refresh = async () => {
      if (!active || running) return;
      running = true;
      try {
        const next = await invoke<WindowsBuildStatus | null>("fetch_windows_build_status", { channel });
        if (!active) return;
        latest = next;
        setBuild(next);
      } catch {
        // Keep the last known status when a refresh fails.
      } finally {
        running = false;
        if (active) schedule();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void refresh();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [channel]);

  useEffect(() => {
    if (!isTauri() || channel !== "nightly") return;
    let disposed = false;
    const unlistenPromise = listen<DownloadEventPayload>(downloadEventName, (event) => {
      if (disposed) return;
      const payload = event.payload;
      if (!payload || payload.version !== versionRef.current) return;
      if (payload.kind === "progress") {
        setActionError("");
        setDownload({ kind: "downloading", received: payload.received, total: payload.total ?? null });
      } else if (payload.kind === "done") {
        setActionError("");
        setDownload({ kind: "done", path: payload.path ?? undefined });
      } else if (payload.kind === "cancelled") {
        setDownload((prev) => (prev.kind === "downloading" ? { kind: "idle" } : prev));
      } else if (payload.kind === "error") {
        setDownload((prev) => (prev.kind === "downloading" ? { kind: "error", message: payload.message || "下载失败" } : prev));
      }
    });
    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [channel]);

  if (!build || (channel !== "nightly" && build.status !== "success")) return null;

  const buildStatus = build?.status;
  const buildVersion = build?.version;
  const prevBuildRef = useRef<{ status: string; version: string | null } | null>(null);
  useEffect(() => {
    if (!buildStatus) return;
    const prev = prevBuildRef.current;
    prevBuildRef.current = { status: buildStatus, version: buildVersion ?? null };

    if (buildStatus !== "success") {
      setReadyPrompt(false);
      return;
    }

    // Only show the 3s "Build succeeded" interlude when a build we watched actively
    // transitions to success. On startup or unchanged polls of an already-finished
    // build, switch straight to the persistent New version state.
    const justFinished = prev
      && (prev.status === "queued" || prev.status === "running")
      && prev.version === buildVersion;

    if (!justFinished) {
      setReadyPrompt(true);
      return;
    }

    setReadyPrompt(false);
    const timer = window.setTimeout(() => setReadyPrompt(true), readyPromptDelayMs);
    return () => window.clearTimeout(timer);
  }, [buildStatus, buildVersion]);

  useEffect(() => {
    setDownload({ kind: "idle" });
    setActionError("");
  }, [buildVersion]);

  const isDownloading = download.kind === "downloading";
  const targetDownloadPct = isDownloading && download.total && download.total > 0
    ? Math.round(clampBuildProgress((download.received / download.total) * 100))
    : 0;
  const displayPct = useSteppedDownloadPercent(targetDownloadPct, isDownloading, reducedMotion);

  if (!build) return null;
  const zh = language === "zh";
  const progress = clampBuildProgress(build.progress);
  const percent = Math.round(progress);
  const active = isBuildActive(build.status);
  const queued = build.status === "queued";
  const interrupted = build.status === "failure" || build.status === "cancelled";
  const stageIndex = buildStageIndex(progress);
  const label = buildStatusLabel(build.status, language);
  const progressLabel = zh ? "Nightly 构建进度" : "Nightly build progress";
  const downloadUrl = buildArtifactDownloadUrl(build.version);
  const showReady = build.status === "success" && readyPrompt;

  const iconMode = isDownloading
    ? "ring"
    : showReady
      ? (download.kind === "done" ? "install" : "arrow")
      : "dot";

  const capsuleLabel = isDownloading
    ? `${displayPct}%`
    : showReady
      ? (download.kind === "done" ? (zh ? "安装" : "Install") : (zh ? "新版本" : "New version"))
      : label;

  const isStageCurrent = (index: number) => {
    if (index !== stageIndex) return false;
    if (active) return true;
    return interrupted;
  };

  const startDownload = async () => {
    if (!build.version || isDownloading) return;
    setActionError("");
    if (!isTauri()) {
      await openExternal(downloadUrl);
      return;
    }
    setDownload({ kind: "downloading", received: 0, total: null });
    try {
      const saved = await invoke<string>("download_windows_build", { version: build.version });
      setDownload((prev) => (prev.kind === "downloading" ? { kind: "done", path: saved } : prev));
    } catch (error) {
      setDownload((prev) => {
        if (prev.kind !== "downloading") return prev;
        const message = String(error ?? "");
        if (message.includes("取消")) return { kind: "idle" };
        return { kind: "error", message: message || "下载失败" };
      });
    }
  };

  const cancelDownload = () => {
    if (isTauri()) void invoke("cancel_windows_build_download").catch(() => {});
  };

  const runInstallerAction = async (command: "install_windows_build" | "reveal_windows_build") => {
    if (!build.version || !isTauri()) return;
    setActionError("");
    try {
      await invoke(command, { version: build.version });
    } catch (error) {
      setActionError(String(error ?? ""));
    }
  };

  return (
    <div
      className="window-build-status"
      data-status={build.status}
      data-ready={showReady || undefined}
      data-active={active || undefined}
      data-motion={reducedMotion ? "reduced" : "full"}
      data-tauri-drag-region="deep"
      role="group"
      aria-label={showReady ? (zh ? `新版本 ${build.version ?? ""} 已就绪` : `New version ${build.version ?? ""} ready`) : buildStatusDetail(build, language)}
    >
      <div className="build-status-capsule" data-ready={showReady || undefined}>
        <span className="build-icon-slot" data-mode={iconMode} aria-hidden="true">
          <span className="build-icon-layer layer-dot">
            <svg className="build-status-glyph" viewBox="0 0 16 16">
              <circle className="build-glyph-pulse" cx="8" cy="8" r={5.4} />
              <circle className="build-glyph-dot" cx="8" cy="8" r={3.4} />
            </svg>
          </span>
          <span className="build-icon-layer layer-arrow">
            <ArrowDown className="build-download-icon" size={14} />
          </span>
          <span className="build-icon-layer layer-ring">
            <DownloadRing percent={displayPct} className="capsule-ring" />
          </span>
          <span className="build-icon-layer layer-install">
            <Download className="build-install-icon" size={14} />
          </span>
        </span>
        <span className="build-status-copy">
          <span className="build-capsule-plain-label" data-accent={showReady || undefined}>{capsuleLabel}</span>
          {!showReady && active && <span className="build-status-percent">{percent}%</span>}
        </span>
        <span
          className="build-capsule-progress"
          data-ready={showReady || undefined}
          role={showReady ? undefined : "progressbar"}
          aria-hidden={showReady || undefined}
          aria-label={progressLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={queued ? undefined : percent}
        >
          <span
            className="build-capsule-progress-fill"
            style={{ transform: `scaleX(${buildProgressFraction(progress)})` }}
          />
        </span>
      </div>
      <div className="build-status-popover" data-compact={showReady || undefined}>
        <div className="build-popover-head">
          <span className="build-popover-title">{showReady ? (zh ? "新版本" : "New version") : label}</span>
          {active && !showReady && <span className="build-popover-percent">{percent}%</span>}
        </div>
        <div className="build-stage-collapse" data-collapsed={showReady || undefined} aria-hidden={showReady || undefined}>
          <div className="build-stage-collapse-inner">
            <ol
              className="build-stage-list"
              style={{ gridTemplateColumns: buildStages.map((stage) => `minmax(${stage.minWidth}px, ${stage.weight}fr)`).join(" ") }}
            >
              {Array.from({ length: buildStageCount }, (_, index) => {
                const current = isStageCurrent(index);
                const failed = Boolean(build.status === "failure" && current);
                const fill = failed ? 1 : buildSegmentFill(progress, index);
                return (
                  <li
                    key={index}
                    className="build-stage-item"
                    data-current={current || undefined}
                    data-failed={build.status === "failure" && current || undefined}
                  >
                    <span className="build-stage-bar">
                      <span className="build-stage-fill" style={{ transform: `scaleX(${fill})` }} />
                    </span>
                    <span className="build-stage-name">{buildStageLabel(index, language)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        {build.status === "running" && build.phase && <p className="build-popover-phase">{build.phase}</p>}
        {build.version && (
          <p className={build.status === "success" ? "build-popover-version build-success-version" : "build-popover-version"} dir="ltr">{build.version}</p>
        )}
        {build.status === "success" && (
          <div className="build-download-area" data-dl={download.kind}>
            <button
              type="button"
              data-dl={download.kind}
              className={`dl-main-btn dl-state-${download.kind}`}
              aria-label={
                isDownloading
                  ? (zh ? "取消下载" : "Cancel download")
                  : download.kind === "done"
                    ? (zh ? "安装" : "Install")
                    : (zh ? "下载安装包" : "Download")
              }
              onClick={
                isDownloading
                  ? cancelDownload
                  : download.kind === "done"
                    ? () => void runInstallerAction("install_windows_build")
                    : () => void startDownload()
              }
            >
              <span className="dl-btn-layer layer-dl-idle" aria-hidden={isDownloading || download.kind === "done" || undefined}>
                <span className="btn-ic-slot">
                  <ArrowDown className="dl-icon-dl" size={15} aria-hidden="true" />
                </span>
                <span className="btn-label-text">{download.kind === "error" ? (zh ? "重试下载" : "Retry") : (zh ? "下载安装包" : "Download")}</span>
              </span>
              <span className="dl-btn-layer layer-dl-downloading" aria-hidden={!isDownloading || undefined}>
                <span className="btn-ic-slot">
                  <DownloadRing percent={displayPct} className="btn-ring" />
                </span>
                <span className="btn-text-swap">
                  <span className="btn-swap-pct">{displayPct}%</span>
                  <span className="btn-swap-cancel">{zh ? "取消" : "Cancel"}</span>
                </span>
              </span>
              <span className="dl-btn-layer layer-dl-done" aria-hidden={download.kind !== "done" || undefined}>
                <span className="btn-ic-slot">
                  <Download className="dl-icon-done" size={15} aria-hidden="true" />
                </span>
                <span className="btn-label-text">{zh ? "安装" : "Install"}</span>
              </span>
            </button>

            <div className="download-sub-collapse" data-open={download.kind === "done" || undefined} aria-hidden={download.kind !== "done" || undefined}>
              <div className="download-sub-inner">
                <button
                  type="button"
                  className="download-secondary-btn"
                  tabIndex={download.kind === "done" ? 0 : -1}
                  onClick={() => void runInstallerAction("reveal_windows_build")}
                >
                  {zh ? "打开文件夹" : "Open folder"}
                </button>
              </div>
            </div>

            <div className="download-sub-collapse error-collapse" data-open={download.kind === "error" || Boolean(actionError) || undefined} aria-hidden={!(download.kind === "error" || actionError) || undefined}>
              <div className="download-sub-inner">
                {download.kind === "error" && <p className="download-error-text">{download.message}</p>}
                {actionError && <p className="download-error-text">{actionError}</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
