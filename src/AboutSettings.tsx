import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ChevronRight, ExternalLink } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { productName, version as bundleVersion } from "../src-tauri/tauri.conf.json";
import appIcon from "../src-tauri/icons/128x128.png";
import type { Language } from "./appearance";
import { readStoredUpdateChannel, updateChannelLabels, updateChannels, writeStoredUpdateChannel, type UpdateChannel } from "./updateChannel";
import { Alert, Button, SettingsCard, SettingsDropdown, SettingsRow } from "./components";
import { AboutResourceLogo } from "./components/AboutResourceLogo";
import apache from "./licenses/apache-2.0.txt?raw";
import lexical from "./licenses/lexical.txt?raw";
import lucide from "./licenses/lucide.txt?raw";
import materialIcons from "./licenses/material-icon-theme.txt?raw";
import mdxeditor from "./licenses/mdxeditor.txt?raw";
import react from "./licenses/react.txt?raw";
import reactMarkdown from "./licenses/react-markdown.txt?raw";
import rust from "./licenses/rust-mit.txt?raw";
import tauri from "./licenses/tauri-mit.txt?raw";
import "./AboutSettings.css";

export const aboutSettingsTitle = { zh: "关于", en: "About" };
export const creditsSettingsTitle = { zh: "鸣谢", en: "Acknowledgments" };

const labels = {
  zh: {
    viewCredits: "查看", license: "许可证", author: "作者", text: "许可证全文", openFailed: "无法打开链接，请重试。",
    updates: "软件更新", checkUpdates: "检查更新", checking: "检查中", upToDate: "已是最新版本", noPublished: "该渠道暂无已发布版本",
    foundNew: "发现新版本", checkFailed: "检查更新失败，请重试",
    download: "下载", retryDownload: "重试下载", downloading: "下载中", install: "安装", retryInstall: "重试安装", cancel: "取消", close: "关闭提示",
    downloadingHint: "正在下载安装包", downloadedReady: "安装包已下载完成", downloadFailed: "下载失败",
  },
  en: {
    viewCredits: "View", license: "License", author: "Author", text: "Full license text", openFailed: "Could not open the link. Try again.",
    updates: "Updates", checkUpdates: "Check for updates", checking: "Checking", upToDate: "You're up to date", noPublished: "No release published on this channel yet",
    foundNew: "New version", checkFailed: "Could not check for updates. Try again.",
    download: "Download", retryDownload: "Retry", downloading: "Downloading", install: "Install", retryInstall: "Retry install", cancel: "Cancel", close: "Dismiss notification",
    downloadingHint: "Downloading installer", downloadedReady: "Ready to install", downloadFailed: "Download failed",
  },
};

type WindowsUpdateCheck = {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  buildingVersion: string | null;
  downloaded: boolean;
};

type DownloadEventPayload = {
  kind: "progress" | "done" | "error" | "cancelled";
  version: string;
  received: number;
  total: number | null;
  message?: string | null;
};

type UpdateAlertState =
  | { kind: "upToDate" | "checkFailed" | "noPublished"; id: string }
  | {
      kind: "update";
      id: string;
      version: string;
      phase: "ready" | "downloading" | "downloaded" | "error" | "installError";
      percent: number | null;
      error?: string;
    };

const resourceUrls = {
  changeNotes: "https://irio.relithy.space/releases",
  repository: "https://github.com/Mirikawww/Irio-for-Windows",
} as const;

type Resource = keyof typeof resourceUrls;
type License = { name: string; text: string };
const mit = (text: string): License => ({ name: "MIT", text });
const apacheLicense = { name: "Apache-2.0", text: apache };
const credits = [
  { name: "Tauri", author: "Tauri Apps Contributors", licenses: [mit(tauri), apacheLicense] },
  { name: "Rust", author: "The Rust Project Developers", licenses: [mit(rust), apacheLicense] },
  { name: "React / React DOM", author: "Meta Platforms, Inc. and affiliates", licenses: [mit(react)] },
  { name: "Lexical", author: "Meta Platforms, Inc. and affiliates", licenses: [mit(lexical)] },
  { name: "MDXEditor", author: "Petyo Ivanov", licenses: [mit(mdxeditor)] },
  { name: "react-markdown", author: "Espen Hovlandsdal", licenses: [mit(reactMarkdown)] },
  { name: "Lucide", author: "Eric Fennis · Lucide Icons and Contributors", licenses: [{ name: "ISC", text: lucide }] },
  { name: "Material Icon Theme", author: "Material Extensions contributors", licenses: [mit(materialIcons)] },
];

export function AboutSettings({ language, version = bundleVersion, onOpenCredits }: {
  language: Language;
  version?: string;
  onOpenCredits: () => void;
}) {
  const copy = labels[language];
  const [openFailed, setOpenFailed] = useState(false);
  const desktop = isTauri();
  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(() => readStoredUpdateChannel());
  const updateCheck = useWindowsUpdateCheck(language, version, updateChannel);

  function changeUpdateChannel(next: UpdateChannel) {
    setUpdateChannel(next);
    writeStoredUpdateChannel(next);
  }
  const resources: { resource: Resource; label: string }[] = [
    { resource: "repository", label: "GitHub" },
    { resource: "changeNotes", label: "Change Notes" },
  ];

  async function openResource(resource: Resource) {
    setOpenFailed(false);
    try {
      await invoke("open_about_resource", { resource });
    } catch {
      setOpenFailed(true);
    }
  }

  return (
    <div className="personal-settings about-settings">
      <SettingsCard className="about-product">
        <div className="about-identity">
          <img src={appIcon} alt="" width={64} height={64} />
          <div className="about-product-details">
            <h2 className="about-product-name">{productName}</h2>
            <span className="about-version">{version}</span>
          </div>
        </div>
        <div className="about-resources">
          {resources.map(({ resource, label }) => (
            <a key={resource} className="personal-button about-resource" href={resourceUrls[resource]}
              data-tooltip={resourceUrls[resource]}
              target="_blank" rel="noopener noreferrer" onClick={(event) => {
                if (!desktop) return;
                event.preventDefault();
                void openResource(resource);
              }}>
              <AboutResourceLogo resource={resource} />{label}<ExternalLink size={14} aria-hidden="true" />
            </a>
          ))}
        </div>
        {openFailed && <p className="personal-hint" role="status">{copy.openFailed}</p>}
      </SettingsCard>
      <SettingsCard>
        <SettingsRow label={<span id="about-updates-label" className="personal-field-label">{copy.updates}</span>}>
          <SettingsDropdown
            id="about-update-channel"
            labelId="about-updates-label"
            value={updateChannel}
            options={updateChannels}
            labelFor={(option) => updateChannelLabels[option]}
            onChange={changeUpdateChannel}
            disabled={updateCheck.busy}
          />
          <Button onClick={() => void updateCheck.checkForUpdates()} disabled={!updateCheck.desktop || updateCheck.checking || updateCheck.busy}
            aria-busy={updateCheck.checking || undefined}>
            {updateCheck.checking ? copy.checking : copy.checkUpdates}
          </Button>
        </SettingsRow>
        <SettingsRow label={<span id="about-credits-label" className="personal-field-label">{creditsSettingsTitle[language]}</span>}>
          <Button aria-labelledby="about-credits-view about-credits-label" onClick={onOpenCredits}>
            <span id="about-credits-view">{copy.viewCredits}</span>
          </Button>
        </SettingsRow>
      </SettingsCard>
      <Alert notices={updateCheck.alertNotices} closeLabel={copy.close} onDismiss={updateCheck.dismissAlert} />
    </div>
  );
}

function useWindowsUpdateCheck(language: Language, version: string, channel: UpdateChannel) {
  const copy = labels[language];
  const desktop = isTauri();
  const [checking, setChecking] = useState(false);
  const [alertState, setAlertState] = useState<UpdateAlertState | null>(null);
  const [busy, setBusy] = useState(false);
  const actionPending = useRef(false);
  const checkRequest = useRef(0);
  const checkPending = useRef(false);
  const checkContext = useRef({ channel, version });
  checkContext.current = { channel, version };

  useEffect(() => {
    checkRequest.current += 1;
    checkPending.current = false;
    setChecking(false);
    setAlertState(null);
    return () => {
      checkRequest.current += 1;
      checkPending.current = false;
    };
  }, [channel, version]);

  const activeVersion = alertState?.kind === "update" ? alertState.version : null;
  const activeVersionRef = useRef(activeVersion);
  activeVersionRef.current = activeVersion;

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    const unlistenPromise = listen<DownloadEventPayload>("windows-update-download", (event) => {
      if (disposed) return;
      const payload = event.payload;
      if (!payload || payload.version !== activeVersionRef.current) return;
      setAlertState((prev) => {
        if (prev?.kind !== "update" || prev.version !== payload.version) return prev;
        if (payload.kind === "progress") {
          const percent = payload.total && payload.total > 0
            ? Math.min(100, Math.max(0, Math.round((payload.received / payload.total) * 100)))
            : prev.percent;
          return { ...prev, phase: "downloading", percent };
        }
        if (payload.kind === "done") return { ...prev, phase: "downloaded", percent: 100 };
        if (payload.kind === "cancelled") return prev.phase === "downloading" ? { ...prev, phase: "ready" } : prev;
        return prev.phase === "downloading" ? { ...prev, phase: "error", error: payload.message || undefined } : prev;
      });
    });
    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [desktop]);

  function nextId() {
    return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now() + Math.random());
  }

  async function checkForUpdates() {
    if (!desktop || checkPending.current || actionPending.current) return;
    checkPending.current = true;
    const request = ++checkRequest.current;
    const isCurrent = () => request === checkRequest.current
      && channel === checkContext.current.channel && version === checkContext.current.version;
    setChecking(true);
    try {
      const next = await invoke<WindowsUpdateCheck>("check_windows_update", { currentVersion: version || null, channel });
      if (!isCurrent()) return;
      if (next.updateAvailable && next.latestVersion) {
        setAlertState({ kind: "update", id: nextId(), version: next.latestVersion, phase: next.downloaded ? "downloaded" : "ready", percent: next.downloaded ? 100 : null });
      } else if (!next.latestVersion) {
        setAlertState({ kind: "noPublished", id: nextId() });
      } else {
        setAlertState({ kind: "upToDate", id: nextId() });
      }
    } catch {
      if (isCurrent()) setAlertState({ kind: "checkFailed", id: nextId() });
    } finally {
      if (isCurrent()) {
        checkPending.current = false;
        setChecking(false);
      }
    }
  }

  async function startDownload(targetVersion: string) {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setAlertState((prev) => prev?.kind === "update" && prev.version === targetVersion
      ? { ...prev, phase: "downloading", percent: 0 }
      : prev);
    try {
      await invoke<string>("download_windows_update", { version: targetVersion });
      setAlertState((prev) => prev?.kind === "update" && prev.version === targetVersion && prev.phase === "downloading"
        ? { ...prev, phase: "downloaded", percent: 100 }
        : prev);
    } catch (error) {
      const message = String(error ?? "");
      if (message.includes("取消")) {
        setAlertState((prev) => prev?.kind === "update" && prev.version === targetVersion && prev.phase === "downloading"
          ? { ...prev, phase: "ready" } : prev);
        return;
      }
      setAlertState((prev) => prev?.kind === "update" && prev.version === targetVersion
        ? { ...prev, phase: "error", error: message || undefined }
        : prev);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  }

  async function installUpdate(targetVersion: string, noticeId: string) {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    try {
      await invoke("install_windows_build", { version: targetVersion });
      setAlertState((prev) => prev?.id === noticeId ? null : prev);
    } catch (error) {
      const message = String(error ?? "");
      setAlertState((prev) => prev?.kind === "update" && prev.id === noticeId ? { ...prev, phase: "installError", error: message } : prev);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  }

  function dismissAlert(id: string) {
    setAlertState((prev) => {
      if (prev?.id !== id) return prev;
      if (prev.kind === "update" && prev.phase === "downloading") {
        void invoke("cancel_windows_build_download").catch(() => {});
      }
      return null;
    });
  }

  const noticeKind = !alertState ? "" : alertState.kind === "update"
    ? "about-update-" + channel + "-" + alertState.version
    : alertState.kind === "upToDate" ? "about-update-up-to-date" : "about-update-" + alertState.kind;
  const alertNotices = !alertState ? [] : alertState.kind !== "update" ? [{
    id: alertState.id,
    kind: noticeKind,
    message: alertState.kind === "upToDate" ? copy.upToDate : alertState.kind === "noPublished" ? copy.noPublished : copy.checkFailed,
  }] : [{
    id: alertState.id,
    kind: noticeKind,
    persistent: true,
    message: alertState.version,
    detail: alertState.phase === "error" || alertState.phase === "installError"
      ? (alertState.error || copy.downloadFailed)
      : alertState.phase === "downloaded"
        ? copy.downloadedReady
        : alertState.phase === "downloading" ? copy.downloadingHint : copy.foundNew,
    progress: alertState.phase === "downloading" ? alertState.percent : undefined,
    action: alertState.phase === "downloading"
      ? { label: copy.cancel, onClick: () => { void invoke("cancel_windows_build_download").catch(() => {}); } }
      : alertState.phase === "downloaded" || alertState.phase === "installError"
        ? { label: alertState.phase === "installError" ? copy.retryInstall : copy.install, disabled: busy, onClick: () => { void installUpdate(alertState.version, alertState.id); } }
        : {
            label: alertState.phase === "error" ? copy.retryDownload : copy.download,
            onClick: () => { void startDownload(alertState.version); },
          },
  }];
  return { desktop, checking, busy, checkForUpdates, alertNotices, dismissAlert };
}

export function CreditsSettings({ language }: { language: Language }) {


  const copy = labels[language];
  return (
    <div className="personal-settings credits-settings">
      <SettingsCard>
        {credits.map((credit) => (
          <CreditRow key={credit.name} credit={credit} copy={copy} />
        ))}
      </SettingsCard>
    </div>
  );
}

function CreditRow({ credit: { name, author, licenses }, copy }: {
  credit: (typeof credits)[number];
  copy: (typeof labels)[Language];
}) {
  const licenseId = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="personal-row credits-row">
      <div className="credits-info">
        <h2>{name}</h2>
        <dl>
          <div><dt>{copy.author}</dt><dd>{author}</dd></div>
          <div><dt>{copy.license}</dt><dd>{licenses.map(({ name }) => name).join(" / ")}</dd></div>
        </dl>
      </div>
      <Button className="credits-license-toggle"
        aria-expanded={expanded} aria-controls={licenseId} onClick={() => setExpanded(!expanded)}>
        {copy.text}<ChevronRight size={14} aria-hidden="true" />
      </Button>
      <div id={licenseId} className="credits-license-content" inert={!expanded}>
        <div className="credits-license-body">
          {licenses.map(({ name, text }) => (
            <div className="credits-license" key={name}>
              <h3>{name}</h3>
              <pre>{text.trim()}</pre>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
