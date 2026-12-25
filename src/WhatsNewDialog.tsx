import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ExternalLink, X } from "lucide-react";
import { Button } from "./components";
import type { Language } from "./appearance";
import type { CSSProperties } from "react";
import type { ReleaseActivityData, ReleaseActivityKind, ReleaseFeature, ReleaseNotes, ReleaseRecord } from "./whatsNew";
import { releaseHistory, releasePages, visibleReleaseStats } from "./whatsNew";
import { localizedReleaseNotes, requestReleaseNotes } from "./releaseNotes";
import type { ReleaseNotesEntry, ReleaseNotesRequest } from "./releaseNotes";
import { requestWhatsNewRelease } from "./whatsNewResource";
import { ChatMessage } from "./ChatMessage";
import { ModelOptionContent } from "./ModelSelector";
import { EffortSlider } from "./components/EffortSlider";
import "./WhatsNewDialog.css";

export function WhatsNewDialog({ release, language, updated, previousVersion, reducedMotion, dark, onDismiss }: {
  previousVersion?: string; reducedMotion: boolean; dark: boolean;
  release: ReleaseRecord; language: Language; updated: boolean; onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const closing = useRef(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [direction, setDirection] = useState("forward");
  const [isClosing, setIsClosing] = useState(false);
  const [activity, setActivity] = useState<ReleaseActivityData | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const [activityKind, setActivityKind] = useState<ReleaseActivityKind>("commits");
  const [activityOpenError, setActivityOpenError] = useState(false);
  const [activityAttempt, setActivityAttempt] = useState(0);
  const [releaseNotes, setReleaseNotes] = useState<ReleaseNotesEntry[] | null>(null);
  const [releaseNotesError, setReleaseNotesError] = useState(false);
  const [releaseNotesAttempt, setReleaseNotesAttempt] = useState(0);
  const [cloudRelease, setCloudRelease] = useState<ReleaseNotes | null>(null);
  const [cloudError, setCloudError] = useState(false);
  const [cloudAttempt, setCloudAttempt] = useState(0);
  const [statsStage, setStatsStage] = useState<"intro" | "moving" | "settled">(reducedMotion ? "settled" : "intro");
  const activityList = useRef<HTMLDivElement>(null);
  const id = useId();
  const zh = language === "zh";
  const pages = releasePages(cloudRelease, activity?.stats ?? (!isTauri() ? {} : undefined));
  const page = pages[Math.min(pageIndex, pages.length - 1)];
  const lastPage = pageIndex >= pages.length - 1;
  const statsState = activity ? null : activityError ? "error" : "loading";
  const cloudState = cloudRelease ? null : cloudError ? "error" : "loading";
  const notesState = releaseNotes ? null : releaseNotesError ? "error" : "loading";
  useLayoutEffect(() => {
    if (pageIndex >= pages.length) setPageIndex(pages.length - 1);
  }, [pageIndex, pages.length]);
  const title = page.kind === "updated" ? (updated ? (zh ? "Irio for Windows 已更新" : "Irio for Windows has been updated") : (zh ? "Irio for Windows 更新内容" : "What's new in Irio for Windows"))
    : page.kind === "stats" ? (zh ? "本次更新一览" : "Behind this update")
      : page.kind === "notes" ? (zh ? "完整更新说明" : "Full release notes")
        : page.kind === "cloud" ? (zh ? "更新内容" : "What's new") : page.feature.title[language];
  const caption = zh ? `第 ${pageIndex + 1} 页，共 ${pages.length} 页` : `Page ${pageIndex + 1} of ${pages.length}`;

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    heading.current?.focus();
    return () => {
      if (element?.open) element.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [pageIndex]);

  useEffect(() => {
    if (!isTauri()) {
      setCloudRelease(null);
      setCloudError(true);
      return;
    }
    let active = true;
    setCloudError(false);
    void requestWhatsNewRelease(release.version).then((result) => {
      if (active) setCloudRelease(result);
    }).catch(() => {
      if (active) {
        setCloudRelease(null);
        setCloudError(true);
      }
    });
    return () => { active = false; };
  }, [release.version, cloudAttempt]);

  useEffect(() => {
    const range = cloudRelease?.activity;
    if (!range || !isTauri()) { setActivityLoading(false); return; }
    let active = true;
    setActivityLoading(true);
    setActivityError(false);
    void invoke<ReleaseActivityData>("fetch_release_activity", range).then((result) => {
      if (active) setActivity(result);
    }).catch(() => {
      if (active) setActivityError(true);
    }).finally(() => {
      if (active) setActivityLoading(false);
    });
    return () => { active = false; };
  }, [cloudRelease?.activity, activityAttempt]);

  useEffect(() => {
    if (!isTauri()) {
      setReleaseNotes(null);
      setReleaseNotesError(true);
      return;
    }
    let active = true;
    setReleaseNotesError(false);
    const request: ReleaseNotesRequest = {
      previousVersion: updated ? previousVersion ?? null : null,
      currentVersion: release.version,
      manifestVersions: releaseHistory.map((item) => item.version),
    };
    void requestReleaseNotes(request).then((result) => {
      if (active) setReleaseNotes(result);
    }).catch(() => {
      if (active) {
        setReleaseNotes(null);
        setReleaseNotesError(true);
      }
    });
    return () => { active = false; };
  }, [release.version, updated, previousVersion, releaseNotesAttempt]);

  useLayoutEffect(() => {
    const element = activityList.current;
    if (!element) return;
    const cards = Array.from(element.querySelectorAll<HTMLAnchorElement>("a"));
    const update = () => {
      const bottom = element.clientHeight - parseFloat(getComputedStyle(element).paddingBottom);
      const minimumVisible = Math.min(3, cards.length);
      let reachedPartialCard = false;
      cards.forEach((card, index) => {
        const cardBottom = card.offsetTop + card.offsetHeight;
        const partial = cardBottom > bottom;
        const visible = index < minimumVisible || (!reachedPartialCard && card.offsetTop < bottom);
        card.style.visibility = visible ? "visible" : "hidden";
        if (visible && partial) reachedPartialCard = true;
        card.toggleAttribute("data-partial", visible && partial);
        card.style.setProperty("--activity-fade-tail", `${Math.max(0, cardBottom - element.clientHeight)}px`);
      });
      element.toggleAttribute("data-empty", cards.length === 0 || cards.every(card => card.style.visibility !== "visible"));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [pageIndex, activityKind, activity, statsStage, reducedMotion]);

  const activityStats = activity?.stats ?? {};
  const availableStats = visibleReleaseStats(activityStats);
  const activityEntries = activity?.entries[activityKind] ?? [];
  const activityTitles: Record<ReleaseActivityKind, string> = {
    commits: zh ? "提交" : "Commits",
    issues: "Issues",
    pullRequests: "PRs",
  };
  const activityDates = activity ? { fromDate: activity.fromDate.slice(0, 10), toDate: activity.toDate.slice(0, 10) } : null;
  async function openAllActivity() {
    if (!cloudRelease?.activity || !activityDates) return;
    setActivityOpenError(false);
    try {
      await invoke("open_release_activity", {
        kind: activityKind, ...cloudRelease.activity, ...activityDates,
      });
    } catch { setActivityOpenError(true); }
  }

  const switcher = useRef<HTMLDivElement>(null);
  const positions = useRef<Array<{ row: DOMRect; children: DOMRect[] }>>([]);
  useLayoutEffect(() => {
    const group = switcher.current;
    if (!group || reducedMotion) return;
    const rows = Array.from(group.children);
    if (statsStage === "intro") {
      const timer = window.setTimeout(() => {
        positions.current = rows.map(row => ({
          row: row.getBoundingClientRect(),
          children: Array.from(row.children, child => child.getBoundingClientRect()),
        }));
        setStatsStage("moving");
      }, 900);
      return () => window.clearTimeout(timer);
    }
    if (statsStage !== "moving") return;
    const targets = rows.map(row => row.getBoundingClientRect());
    const animations = rows.map((row, index) => {
      const before = positions.current[index];
      const after = targets[index];
      const childTargets = Array.from(row.children, child => child.getBoundingClientRect());
      const rowAnimation = row.animate([
        { transform: `translate(${before.row.left - after.left}px, ${before.row.top - after.top}px)` },
        { transform: "none" },
      ], { duration: 540, delay: index * 35, easing: "cubic-bezier(.22,.8,.2,1)", fill: "backwards" });
      const childAnimations = Array.from(row.children, (child, childIndex) => {
        const from = before.children[childIndex];
        const to = childTargets[childIndex];
        if (!from || !to) return null;
        const x = (from.left - before.row.left) - (to.left - after.left);
        const y = (from.top - before.row.top) - (to.top - after.top);
        return child.animate([
          { transform: `translate(${x}px, ${y}px)` },
          { transform: "none" },
        ], { duration: 430, delay: index * 35 + childIndex * 28, easing: "cubic-bezier(.22,.8,.2,1)", fill: "backwards" });
      }).filter((animation): animation is Animation => animation !== null);
      return [rowAnimation, ...childAnimations];
    }).flat();
    let active = true;
    void Promise.all(animations.map(animation => animation.finished)).then(() => {
      if (active) setStatsStage("settled");
    }).catch(() => {});
    return () => { active = false; animations.forEach(animation => animation.cancel()); };
  }, [page.kind, statsStage, reducedMotion, availableStats.length]);

  useEffect(() => {
    if (!availableStats.some(({ key }) => key === activityKind) && availableStats.length) setActivityKind(availableStats[0].key);
  }, [activity]);

  function navigate(next: number) {
    if (closing.current || next < 0 || next >= pages.length) return;
    setDirection(next > pageIndex ? "forward" : "back");
    setStatsStage(reducedMotion ? "settled" : "intro");
    setPageIndex(next);
  }
  async function dismiss() {
    if (closing.current) return;
    closing.current = true;
    setIsClosing(true);
    const element = dialog.current;
    if (element?.open && element.closest('[data-motion="full"]') && typeof element.animate === "function") {
      const style = getComputedStyle(element);
      element.dataset.closing = "true";
      await element.animate([{ opacity: style.opacity, transform: style.transform }, { opacity: 0, transform: "scale(.98)" }],
        { duration: 120, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
    }
    element?.close();
    onDismiss();
  }

  return <dialog ref={dialog} className="whats-new-dialog" data-theme={dark ? "dark" : "light"} style={{ colorScheme: dark ? "dark" : "light" }} aria-labelledby={`${id}-title`}
    onCancel={(event) => { event.preventDefault(); void dismiss(); }}
    onKeyDown={(event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "ArrowRight") { event.preventDefault(); navigate(pageIndex + 1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); navigate(pageIndex - 1); }
    }}>
    <Button variant="icon" className="whats-new-close" aria-label={zh ? "关闭" : "Close"}
      disabled={isClosing} onClick={() => void dismiss()}><X size={18} aria-hidden="true" /></Button>
    <div className="whats-new-body" key={pageIndex}>
      <section className={`whats-new-page whats-new-page-${direction}`} data-page={page.kind} data-state={page.kind === "notes" ? notesState ?? undefined : page.kind === "stats" ? statsState ?? undefined : page.kind === "cloud" ? cloudState ?? undefined : undefined}>
        {page.kind === "feature" && <FeaturePreview feature={page.feature} language={language} reducedMotion={reducedMotion} />}
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>
          {page.kind === "updated" ? <>
            <span className="whats-new-product-name">Irio for Windows</span>
            <span className="whats-new-update-status">{zh ? "更新完成" : "Update complete"}</span>
          </> : title}
        </h2>
        {page.kind === "updated" && <div className="whats-new-versions" dir="ltr"
          data-transition={previousVersion && !reducedMotion ? "upgrade" : undefined}>
          {previousVersion && <span className="whats-new-previous">
            <span className="whats-new-version-label">{zh ? "升级前" : "Previous"} </span>{previousVersion}
          </span>}
          <strong><span className="whats-new-version-label">{zh ? "当前版本" : "Current"} </span>{release.version}</strong>
        </div>}
        {page.kind === "stats" && (!activity && activityLoading ? <div className="whats-new-stats-fetch-state" role="status">{zh ? "正在从 GitHub 获取本次更新记录…" : "Fetching this release activity from GitHub…"}</div>
          : activityError && !activity ? <div className="whats-new-stats-fetch-state">
            <p role="status">{zh ? "暂时无法读取 GitHub 活动。" : "GitHub activity is temporarily unavailable."}</p>
            <Button onClick={() => { setActivityError(false); setActivityAttempt((value) => value + 1); }}>{zh ? "重试" : "Retry"}</Button>
          </div> : <div className="whats-new-stats-layout" data-stage={reducedMotion ? "settled" : statsStage}>
            <div ref={switcher} className="whats-new-stat-switcher" role="group" aria-label={zh ? "活动类别" : "Activity category"}>
              {availableStats.map(({ key, count }) => <button key={key} type="button"
                className="whats-new-stat-row" aria-pressed={activityKind === key}
                onClick={() => { setActivityKind(key); setActivityOpenError(false); }}>
                <strong>{count.toLocaleString(zh ? "zh-CN" : "en")}</strong>
                <span>{activityTitles[key]}</span>
              </button>)}
            </div>
            {activity && (reducedMotion || statsStage === "settled") && <section className="whats-new-activity-panel" aria-label={activityTitles[activityKind]}>
              <div className="whats-new-activity-list" ref={activityList} aria-live="polite">
                <p className="whats-new-overflow">{zh ? "点击下方「查看全部」阅读完整记录。" : "Select View all to read the full history."}</p>
                {activityEntries.slice(0, 6).map((entry, index) => <a key={activityKind + entry.id}
                  className="whats-new-activity-item" href={entry.url} target="_blank" rel="noreferrer"
                  style={{ "--activity-index": index } as CSSProperties}
                  onClick={(event) => {
                    event.preventDefault();
                    void invoke("open_release_activity_item", { url: entry.url }).catch(() => setActivityOpenError(true));
                  }}>
                  <span>{entry.title}</span>
                  <small><bdi>{entry.id}</bdi>{entry.detail && <bdi>{entry.detail}</bdi>}</small>
                </a>)}
              </div>
              <footer className="whats-new-activity-footer">
                {activityOpenError && <span role="status">{zh ? "无法打开链接" : "Could not open link"}</span>}
                <Button onClick={() => void openAllActivity()}>
                  {zh ? "查看全部" : "View all"}<ExternalLink size={14} aria-hidden="true" />
                </Button>
              </footer>
            </section>}
          </div>)}
        {page.kind === "feature" && <p className="whats-new-description">{page.feature.description[language]}</p>}
        {page.kind === "cloud" && (cloudError
          ? <div className="whats-new-stats-fetch-state">
            <p role="status">{zh ? "暂时无法读取更新内容" : "Update details are temporarily unavailable"}</p>
            <Button onClick={() => setCloudAttempt((value) => value + 1)}>{zh ? "重试" : "Retry"}</Button>
          </div>
          : <div className="whats-new-stats-fetch-state" role="status">{zh ? "正在获取更新内容" : "Fetching update details"}</div>)}
        {page.kind === "notes" && <div className="whats-new-release-notes" data-state={notesState ?? undefined}>
          {notesState === "loading" ? <div className="whats-new-stats-fetch-state" role="status">
            {zh ? "正在从 Release Notes 获取完整更新说明" : "Fetching full release notes"}
          </div> : notesState === "error" ? <div className="whats-new-stats-fetch-state">
            <p role="status">{zh ? "暂时无法读取完整更新说明" : "Full release notes are temporarily unavailable"}</p>
            <Button onClick={() => setReleaseNotesAttempt((value) => value + 1)}>{zh ? "重试" : "Retry"}</Button>
          </div> : releaseNotes ? <>
            {releaseNotes.map((entry) => <section key={entry.version} className="whats-new-release-notes-version" aria-label={entry.version}>
              <h3>{entry.version}</h3>
              {entry.notes ? <ChatMessage role="assistant" language={language} text={localizedReleaseNotes(entry.notes, language)} />
                : <p className="whats-new-release-notes-missing" role="status">
                  {zh ? "暂时无法读取此版本的更新说明" : "Release notes for this version are temporarily unavailable"}
                </p>}
            </section>)}
          </> : null}
        </div>}
      </section>
    </div>
    <footer className="whats-new-footer">
      <div className="whats-new-navigation">
        {pageIndex > 0 && <Button disabled={isClosing} onClick={() => navigate(pageIndex - 1)}>{zh ? "上一步" : "Back"}</Button>}
      </div>
      <div className="whats-new-progress" role="progressbar" aria-label={zh ? "更新介绍进度" : "Update tour progress"}
        aria-valuemin={1} aria-valuemax={pages.length} aria-valuenow={pageIndex + 1} aria-valuetext={caption}>
        {pages.map((_, index) => <span key={index} data-current={index === pageIndex || undefined} data-active={index <= pageIndex || undefined} />)}
      </div>
      <Button className="whats-new-next" disabled={isClosing} onClick={() => lastPage ? void dismiss() : navigate(pageIndex + 1)}>
        {lastPage ? (zh ? "完成" : "Done") : (zh ? "下一步" : "Next")}
      </Button>
    </footer>
  </dialog>;
}

const timelines = {
  conversation: [450, 950, 1250, 1550, 1850, 2150, 2450],
  providers: [720, 1350, 2000],
  markdown: [],
};

function FeaturePreview({ feature, language, reducedMotion }: {
  feature: ReleaseFeature; language: Language; reducedMotion: boolean;
}) {
  const zh = language === "zh";
  const [step, setStep] = useState(0);
  const frames = timelines[feature.preview] ?? [];
  useEffect(() => {
    if (reducedMotion) return;
    const timers = frames.map((delay, index) => window.setTimeout(() => setStep(index + 1), delay));
    return () => timers.forEach(window.clearTimeout);
  }, [reducedMotion, frames]);
  const frame = reducedMotion ? frames.length : step;
  const reply = zh ? ["傍晚，", "风把", "最后一片", "晚霞", "吹进了", "湖里。"]
    : ["At dusk, ", "the wind ", "swept ", "the last light ", "into ", "the lake."];
  const models = [{ name: "GPT-4.1", modelId: "gpt-4.1" }, { name: "Claude Sonnet 4", modelId: "claude-sonnet-4" }];
  return <div className="whats-new-preview" inert aria-hidden="true">
    {feature.preview === "conversation" ? <div className="whats-new-chat">
      <ChatMessage role="user" sentAt={0} language={language} text={zh ? "用一句话写日落。" : "Describe sunset in one sentence."} />
      <ChatMessage role="assistant" language={language} streaming={frame < frames.length} connecting={frame === 0}
        text={reply.slice(0, Math.max(0, frame - 1)).join("")} />
    </div> : feature.preview === "providers" ? <div className="model-panel whats-new-models">
      <div className="model-results">
        {models.map((model, index) => {
          const selected = index === (frame ? 1 : 0);
          return <button type="button" key={model.modelId} data-active={selected || undefined}>
            <ModelOptionContent model={model} selected={selected} />
          </button>;
        })}
      </div>
      <EffortSlider label={zh ? "思考强度" : "Reasoning effort"} value={frame < 2 ? "Low" : frame === 2 ? "Medium" : "High"} onChange={() => {}} />
    </div> : <div className="whats-new-math">
      <ChatMessage role="assistant" language={language}
        text={"$c = \\sqrt{a^2 + b^2}$\n\n```python\nmath.hypot(3, 4)  # 5.0\n```"} />
    </div>}
  </div>;
}
