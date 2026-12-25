import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowUp, Info, Palette, PanelLeftClose, PanelLeftOpen, Server, Settings, Square, SquarePen } from "lucide-react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { version as packageVersion } from "../package.json";
import { captureDraft, flyMessage, messageFlightDuration, shouldAnimateMessageEntry } from "./messageSendMotion";
import { captureConversationList } from "./conversationListMotion";
import { appendAssistantDelta, applyGenerationEvent } from "./generationState";
import type { GenerationEvent } from "./generationState";
import { prepareGenerationMessages } from "./generationRequest";

import { nextReleaseState, releaseHistory, releaseStateKey } from "./whatsNew";
import { preloadReleaseNotes } from "./releaseNotes";
import { preloadWhatsNewRelease } from "./whatsNewResource";
import { BuildStatusIndicator } from "./BuildStatusIndicator";
import { selectedMathSource } from "./mathClipboard";
import { useModelSelection } from "./modelSelection";
import { appendMessage, loadConversations, newConversation, saveConversation } from "./conversations";
import type { Conversation } from "./conversations";
import type { Message } from "./ChatMessage";
import { ComposerAddMenu, DraftAttachments } from "./ChatAttachments";
import { attachmentFeedbackMessage } from "./attachmentCopy";
import type { ChatAttachment } from "./ChatAttachments";
import { maxChatAttachments, selectAttachments } from "./attachmentSelection";
import type { AttachmentFeedback } from "./attachmentSelection";
import type { MDXEditorMethods } from "@mdxeditor/editor";
import { hasComposerContent } from "./composerContent";
import { Alert, Button, SettingsEntry, TooltipLayer, UserAvatar } from "./components";
import { aboutSettingsTitle, appearanceSettingsTitle, creditsSettingsTitle, personalSettingsTitle, providerSettingsTitle } from "./settingsTitles";
import { interfaceCopy, readSystemLanguage } from "./appearance";
import type { InterfaceDensity, Language, LanguagePreference, MotionPreference, ThemePreference } from "./appearance";
import "./App.css";

const ChatMessage = lazy(() => import("./ChatMessage").then(module => ({ default: module.ChatMessage })));
const WhatsNewDialog = lazy(() => import("./WhatsNewDialog").then(module => ({ default: module.WhatsNewDialog })));
const ComposerEditor = lazy(() => import("./ComposerEditor").then(module => ({ default: module.ComposerEditor })));
const ModelSelector = lazy(() => import("./ModelSelector").then(module => ({ default: module.ModelSelector })));
const PersonalSettings = lazy(() => import("./PersonalSettings").then(module => ({ default: module.PersonalSettings })));
const AppearanceSettings = lazy(() => import("./AppearanceSettings").then(module => ({ default: module.AppearanceSettings })));
const AboutSettings = lazy(() => import("./AboutSettings").then(module => ({ default: module.AboutSettings })));
const CreditsSettings = lazy(() => import("./AboutSettings").then(module => ({ default: module.CreditsSettings })));
const ProviderSettings = lazy(() => import("./ProviderSettings").then(module => ({ default: module.ProviderSettings })));

const settingsEntries = [
  { id: "personal", title: personalSettingsTitle, icon: null },
  { id: "appearance", title: appearanceSettingsTitle, icon: Palette },
  { id: "providers", title: providerSettingsTitle, icon: Server },
  { id: "about", title: aboutSettingsTitle, icon: Info },
] as const;

type SettingsPage = (typeof settingsEntries)[number]["id"];
type AttachmentNotice = { id: string; kind: Exclude<keyof AttachmentFeedback, "overflow">; overflow?: boolean };
const attachmentNoticeKinds = ["limit", "duplicate", "readError"] as const;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const conversationFadeDuration = 160;

function welcomeText(language: Language, hour: number) {
  if (hour < 5) return language === "zh" ? "夜深了" : "Hello";
  if (language === "zh") {
    if (hour < 9) return "早上好";
    if (hour < 11) return "上午好";
    if (hour < 13) return "中午好";
    return hour < 18 ? "下午好" : "晚上好";
  }
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

function WelcomeGreeting({ language, name }: { language: Language; name: string | null }) {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const update = () => setHour(new Date().getHours());
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);

  const greeting = welcomeText(language, hour);
  const displayName = name?.trim();
  return (
    <h1 className="chat-welcome">
      {greeting}{displayName && <>{language === "zh" ? "，" : ", "}<bdi>{displayName}</bdi></>}
    </h1>
  );
}

function fadeWelcome(composer: HTMLElement, signal: AbortSignal) {
  const greeting = composer.querySelector<HTMLElement>(".chat-welcome");
  if (!greeting) return;
  const opacity = Number(getComputedStyle(greeting).opacity);
  if (!opacity) return;

  // Keep the greeting at its current screen position as the composer moves down.
  const bounds = greeting.getBoundingClientRect();
  const copy = greeting.cloneNode(true) as HTMLElement;
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    position: "fixed", inset: "auto", left: bounds.left + "px", top: bounds.top + "px",
    width: bounds.width + "px", animation: "none", pointerEvents: "none",
  });
  composer.before(copy);
  const fade = copy.animate([{ opacity }, { opacity: 0 }], { duration: 180, easing: "ease-out", fill: "forwards" });
  const remove = () => {
    signal.removeEventListener("abort", remove);
    copy.remove();
    fade.cancel();
  };
  fade.onfinish = remove;
  signal.addEventListener("abort", remove, { once: true });
}

function App({ initialSystemLanguage }: { initialSystemLanguage: Language }) {
  const [collapsed, setCollapsed] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [providerEditor, setProviderEditor] = useState<"edit" | null>(null);
  const settingsOpen = settingsPage !== null;
  const selection = useModelSelection(settingsOpen);
  const activeSettings = settingsEntries.find(({ id }) => id === settingsPage);
  const [maximized, setMaximized] = useState(false);
  const settingsTitle = useRef<HTMLHeadingElement>(null);
  const profileWriting = useRef(false);
  const profileRevision = useRef(0);
  const [draft, setDraft] = useState("");
  const draftHasContent = useMemo(() => hasComposerContent(draft), [draft]);
  const [{ attachments, notices }, setAttachmentDraft] = useState<{
    attachments: ChatAttachment[];
    notices: AttachmentNotice[];
  }>({ attachments: [], notices: [] });
  const [checkingAttachments, setCheckingAttachments] = useState(false);
  const attachmentQueue = useRef<File[][] | null>(null);
  const attachmentLimitReached = attachments.length >= maxChatAttachments;
  const nextAttachment = useRef(0);
  const nextAttachmentNotice = useRef(0);
  const [conversation, setConversation] = useState(newConversation);
  const conversationRef = useRef(conversation);
  const [history, setHistory] = useState<Conversation[]>([]);
  const historyRef = useRef<Conversation[]>([]);
  const generationRuns = useRef(new Map<string, {
    requestId: string; buffer: string; timer?: number; startedAt: number; modelId: string; modelName: string; effort: string; savedAt: number; outputTokens?: number; isStreamed?: boolean; firstTextAt?: number; lastTextAt?: number;
  }>());
  const [pendingConversations, setPendingConversations] = useState<Set<string>>(() => new Set());
  const [thinkingEntry, setThinkingEntry] = useState<{ requestId: string; durationMs: number } | null>(null);
  const [storageError, setStorageError] = useState<"load" | "save" | "generation" | null>(null);
  const drafts = useRef(new Map<string, { text: string; attachments: ChatAttachment[] }>());
  const conversationList = useRef<HTMLElement>(null);
  const playListMotion = useRef<ReturnType<typeof captureConversationList>>(undefined);
  const { messages } = conversation;
  const emptyConversation = messages.length === 0;
  const messageList = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const smoothFollow = useRef(false);
  const skipNextMessageScroll = useRef(false);
  const finalSmoothScroll = useRef(false);
  const lastViewedConversation = useRef(conversation.id);
  const exitingList = useRef<HTMLDivElement>(null);
  const [exitingChat, setExitingChat] = useState<Conversation | null>(null);
  const draftEditor = useRef<MDXEditorMethods>(null);
  const composerForm = useRef<HTMLFormElement>(null);
  const chatTransition = useRef<{ top: number; opacity: number } | null>(null);
  const exitOpacity = useRef(1);
  const sendOrigin = useRef<ReturnType<typeof captureDraft> | null>(null);
  const sendLifetime = useRef<AbortController | null>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileEmail, setProfileEmail] = useState<string | null>(null);
  const [profileOccupation, setProfileOccupation] = useState<string | null>(null);
  const [profileGender, setProfileGender] = useState<string | null>(null);
  const [version, setVersion] = useState(packageVersion);
  const [versionReady, setVersionReady] = useState(!isTauri());
  const [previousVersion, setPreviousVersion] = useState<string>();
  const [whatsNew, setWhatsNew] = useState<{ updated: boolean } | null>(null);
  const currentRelease = releaseHistory.find((release) => release.version === version);
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(() => {
    const saved = localStorage.getItem("irio.language");
    return saved === "zh" || saved === "en" ? saved : "system";
  });
  const [systemLanguage, setSystemLanguage] = useState(initialSystemLanguage);
  const language = languagePreference === "system" ? systemLanguage : languagePreference;
  const [theme, setTheme] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem("irio.theme");
    return saved === "dark" || saved === "light" ? saved : "system";
  });
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const dark = theme === "system" ? systemDark : theme === "dark";
  const [motionPreference, setMotionPreference] = useState<MotionPreference>(() => {
    const saved = localStorage.getItem("irio.motion");
    return saved === "reduce" || saved === "full" ? saved : "system";
  });
  const [systemReducedMotion, setSystemReducedMotion] = useState(() => matchMedia(reducedMotionQuery).matches);
  const reducedMotion = motionPreference === "system" ? systemReducedMotion : motionPreference === "reduce";
  const [density, setDensity] = useState<InterfaceDensity>(() =>
    localStorage.getItem("irio.density") === "compact" ? "compact" : "comfortable",
  );
  const copy = interfaceCopy[language];
  const [resizing, setResizing] = useState(false);
  const [preferredWidth, setPreferredWidth] = useState(260);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const maxWidth = Math.min(480, Math.floor(windowWidth / 2));
  const minWidth = Math.min(144, maxWidth);
  const clampWidth = (width: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
  const sidebarWidth = clampWidth(preferredWidth);

  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const query = matchMedia(reducedMotionQuery);
    const update = () => setSystemReducedMotion(query.matches);
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark-theme", dark);
  }, [dark]);

  const startupComplete = useRef(false);
  useEffect(() => {
    if (!isTauri()) return;
    const main = getCurrentWindow();
    let active = true;
    // Hidden WebViews can suspend animation frames. Reveal after the themed DOM commits.
    void main.setTheme(theme === "system" ? null : theme).catch(console.error).then(async () => {
      if (!active || startupComplete.current) return;
      const visible = await main.isVisible();
      if (!active) return;
      if (!visible) await main.show();
      startupComplete.current = true;
    }).catch(console.error);
    return () => { active = false; };
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const current = await readSystemLanguage();
      if (active) setSystemLanguage(current);
    };
    window.addEventListener("languagechange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("languagechange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void getVersion().then((installedVersion) => {
      if (!active) return;
      setVersion(installedVersion);
      setVersionReady(true);
    }).catch(console.error);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!versionReady) return;
    try {
      let previous: unknown = null;
      try { previous = JSON.parse(localStorage.getItem(releaseStateKey) ?? "null"); } catch { /* Establish a new baseline for an invalid record. */ }
      const state = nextReleaseState(previous, version);
      setPreviousVersion(state.previousVersion);
      localStorage.setItem(releaseStateKey, JSON.stringify(state));
      if (currentRelease) {
        preloadReleaseNotes({
          previousVersion: state.pending ? state.previousVersion ?? null : null,
          currentVersion: version,
          manifestVersions: releaseHistory.map((item) => item.version),
        });
        preloadWhatsNewRelease(version);
      }
      if (state.pending && currentRelease) setWhatsNew({ updated: true });
    } catch (error) { console.error("Could not track the installed version", error); }
  }, [version, versionReady, currentRelease]);

  function dismissWhatsNew() {
    if (whatsNew?.updated) {
      try { localStorage.setItem(releaseStateKey, JSON.stringify({ version, previousVersion, pending: false })); }
      catch (error) { console.error("Could not save update tour dismissal", error); }
    }
    setWhatsNew(null);
  }

  useEffect(() => {
    function updateMathSelection() {
      const selection = document.getSelection();
      const ranges = selection && !selection.isCollapsed
        ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)) : [];
      messageList.current?.querySelectorAll(".katex-html").forEach((formula) => {
        formula.classList.toggle("math-selected", ranges.some((range) => range.intersectsNode(formula)));
      });
    }
    document.addEventListener("selectionchange", updateMathSelection);
    return () => document.removeEventListener("selectionchange", updateMathSelection);
  }, []);

  useEffect(() => () => {
    for (const [id, run] of generationRuns.current) {
      if (run.timer !== undefined) window.clearTimeout(run.timer);
      void invoke("cancel_generation", { conversationId: id, requestId: run.requestId }).catch(() => {});
    }
    generationRuns.current.clear();
  }, []);

  useLayoutEffect(() => {
    const list = messageList.current;
    if (!list || !stickToBottom.current) return;
    if (skipNextMessageScroll.current) return;
    const behavior: ScrollBehavior = smoothFollow.current || finalSmoothScroll.current ? "smooth" : "auto";
    list.scrollTo({ top: list.scrollHeight, behavior });
    finalSmoothScroll.current = false;
    const frame = requestAnimationFrame(() => {
      if (stickToBottom.current) list.scrollTo({ top: list.scrollHeight, behavior });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);

  useEffect(() => {
    const composer = composerForm.current;
    const list = messageList.current;
    if (!composer || !list) return;

    const observer = new ResizeObserver(() => {
      const atBottom = list.scrollHeight - list.clientHeight - list.scrollTop <= 1;
      list.style.setProperty("--composer-height", `${composer.offsetHeight}px`);
      if (atBottom || smoothFollow.current || finalSmoothScroll.current) {
        const behavior: ScrollBehavior = smoothFollow.current || finalSmoothScroll.current ? "smooth" : "auto";
        list.scrollTo({ top: list.scrollHeight, behavior });
        finalSmoothScroll.current = false;
      }
    });
    observer.observe(composer);
    observer.observe(list);
    return () => observer.disconnect();
  }, [conversation.id, settingsOpen]);

  useLayoutEffect(() => {
    if (!exitingChat) return;
    const list = exitingList.current;
    if (!list || reducedMotion) {
      setExitingChat(null);
      return;
    }

    const fade = list.animate([{ opacity: exitOpacity.current }, { opacity: 0 }], {
      duration: conversationFadeDuration, easing: "ease-out", fill: "forwards",
    });
    fade.onfinish = () => setExitingChat(null);
    return () => {
      fade.onfinish = null;
      fade.cancel();
    };
  }, [exitingChat, reducedMotion, settingsOpen]);

  useLayoutEffect(() => {
    if (settingsOpen || reducedMotion) return;
    const lifetime = new AbortController();
    sendLifetime.current = lifetime;
    return () => {
      lifetime.abort();
      sendLifetime.current = null;
    };
  }, [conversation.id, settingsOpen, reducedMotion]);

  useLayoutEffect(() => {
    const source = sendOrigin.current;
    sendOrigin.current = null;
    const transition = chatTransition.current;
    chatTransition.current = null;
    const composer = composerForm.current;
    const list = messageList.current;
    if (!composer || !list || settingsOpen) return;

    list.style.setProperty("--composer-height", composer.offsetHeight + "px");
    const switched = lastViewedConversation.current !== conversation.id;
    lastViewedConversation.current = conversation.id;
    const skipScrollForSmoothSend = skipNextMessageScroll.current;
    skipNextMessageScroll.current = false;
    if (source || switched || stickToBottom.current) {
      const behavior: ScrollBehavior = skipScrollForSmoothSend || smoothFollow.current ? "smooth" : "auto";
      list.scrollTo({ top: list.scrollHeight, behavior });
    }
    if (source && sendLifetime.current) {
      flyMessage(source, composer, list, sendLifetime.current.signal);
      return;
    }
    if (!transition) return;

    const fade = messages.length ? list.animate([{ opacity: transition.opacity }, { opacity: 1 }], {
      duration: conversationFadeDuration, easing: "ease-out",
    }) : null;
    const offset = transition.top - composer.getBoundingClientRect().top;
    const motion = Math.abs(offset) < 1 ? null : composer.animate([
      { translate: "0 " + offset + "px" },
      { translate: "0 0" },
    ], { duration: 420, easing: "cubic-bezier(0.22, 0.78, 0.18, 1)" });
    return () => {
      motion?.cancel();
      fade?.cancel();
    };
  }, [messages.length, settingsOpen, conversation.id]);

  useEffect(() => {
    let active = true;
    loadConversations().then((saved) => {
      if (!active) return;
      setHistory((current) => {
        const ids = new Set(current.map((chat) => chat.id));
        const merged = [...current, ...saved.filter((chat) => !ids.has(chat.id))];
        historyRef.current = merged;
        return merged;
      });
    }).catch(() => { if (active) setStorageError("load"); });
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    conversationList.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    playListMotion.current?.();
    playListMotion.current = undefined;
  }, [conversation.id, conversation.title, settingsOpen]);

  function startConversation() {
    if (settingsOpen) {
      flushSync(() => {
        setSettingsPage(null);
        setProviderEditor(null);
        setCreditsOpen(false);
      });
    }
    openConversation(emptyConversation ? conversation : newConversation());
  }

  function openConversation(next: Conversation) {
    if (next.id === conversation.id) {
      draftEditor.current?.focus();
      return;
    }
    if (!emptyConversation) {
      drafts.current.set(conversation.id, { text: draftEditor.current?.getMarkdown() ?? draft, attachments });
    }
    const saved = drafts.current.get(next.id);
    const switchingEmptyState = emptyConversation !== (next.messages.length === 0);
    if (!reducedMotion && switchingEmptyState && composerForm.current) {
      const returning = next.id === exitingChat?.id ? exitingList.current : null;
      chatTransition.current = {
        top: composerForm.current.getBoundingClientRect().top,
        opacity: returning ? Number(getComputedStyle(returning).opacity) : 0,
      };
      if (!emptyConversation && messageList.current) {
        exitOpacity.current = Number(getComputedStyle(messageList.current).opacity);
      }
    }
    if (emptyConversation || !next.messages.length) {
      playListMotion.current = captureConversationList(conversationList.current);
    }
    drafts.current.delete(next.id);
    attachmentQueue.current = null;
    sendOrigin.current = null;
    conversationRef.current = next;
    flushSync(() => {
      setCheckingAttachments(false);
      setExitingChat(!reducedMotion && !settingsOpen && !next.messages.length ? conversation : null);
      setConversation(next);
      setDraft(saved?.text ?? "");
      setAttachmentDraft({ attachments: saved?.attachments ?? [], notices: [] });
    });
    draftEditor.current?.focus();
  }

  function updateConversationById(id: string, update: (current: Conversation) => Conversation) {
    const current = conversationRef.current.id === id
      ? conversationRef.current
      : historyRef.current.find((chat) => chat.id === id);
    if (!current) return null;
    const next = update(current);
    if (conversationRef.current.id === id) {
      conversationRef.current = next;
      setConversation(next);
    }
    const previous = historyRef.current;
    const found = previous.some((chat) => chat.id === id);
    const replaced = found ? previous.map((chat) => chat.id === id ? next : chat) : [next, ...previous];
    historyRef.current = replaced;
    setHistory(replaced);
    return next;
  }

  function setConversationPending(id: string, pending: boolean) {
    setPendingConversations((current) => {
      const next = new Set(current);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function flushGenerationBuffer(id: string, run: NonNullable<ReturnType<typeof generationRuns.current.get>>) {
    if (run.timer !== undefined) window.clearTimeout(run.timer);
    run.timer = undefined;
    const delta = run.buffer;
    run.buffer = "";
    if (!delta) return;
    const updated = updateConversationById(id, (current) => appendAssistantDelta(current, run.requestId, delta));
    if (updated && Date.now() - run.savedAt >= 800) {
      run.savedAt = Date.now();
      void saveConversation(updated).catch(() => setStorageError("save"));
    }
  }

  function receiveGenerationEvent(event: GenerationEvent) {
    const run = generationRuns.current.get(event.conversationId);
    if (!run || run.requestId !== event.requestId) return;
    if (event.kind === "connected") {
      updateConversationById(event.conversationId, (current) => applyGenerationEvent(current, run.requestId, event));
      return;
    }
    if (event.kind === "usage") {
      run.outputTokens = event.outputTokens;
      return;
    }
    if (event.kind === "delta") {
      run.isStreamed = event.isStreamed ?? run.isStreamed;
      if (event.delta) {
        const receivedAt = performance.now();
        run.firstTextAt ??= receivedAt;
        run.lastTextAt = receivedAt;
      }
      run.buffer += event.delta ?? "";
      if (run.timer === undefined) {
        run.timer = window.setTimeout(() => flushGenerationBuffer(event.conversationId, run), 24);
      }
      return;
    }

    flushGenerationBuffer(event.conversationId, run);
    finalSmoothScroll.current = smoothFollow.current;
    smoothFollow.current = false;
    const completedAt = Date.now();
    const elapsedMs = completedAt - run.startedAt;
    const updated = updateConversationById(event.conversationId, (current) => {
      const result = applyGenerationEvent(current, run.requestId, event);
      if (event.kind !== "done" || result === current) return result;
      return {
        ...result,
        messages: result.messages.map((message) => message.role === "assistant" && message.requestId === run.requestId
          ? {
            ...message, modelId: run.modelId, modelName: run.modelName, effort: run.effort,
            elapsedMs, completedAt, isStreamed: event.isStreamed ?? run.isStreamed, outputTokens: event.outputTokens ?? run.outputTokens,
            decodeMs: event.decodeMs ?? (run.lastTextAt !== undefined && run.firstTextAt !== undefined
              ? run.lastTextAt - run.firstTextAt : undefined),
          }
          : message),
      };
    });
    generationRuns.current.delete(event.conversationId);
    setConversationPending(event.conversationId, false);
    if (updated) void saveConversation(updated).catch(() => setStorageError("save"));
  }

  function stopCurrentGeneration() {
    const id = conversationRef.current.id;
    const run = generationRuns.current.get(id);
    if (!run) return;
    receiveGenerationEvent({ conversationId: id, requestId: run.requestId, kind: "stopped" });
    void invoke("cancel_generation", { conversationId: id, requestId: run.requestId }).catch(console.error);
  }

  const stopGenerationFromShortcut = useEffectEvent(stopCurrentGeneration);
  useEffect(() => {
    function handleGenerationEscape(event: globalThis.KeyboardEvent) {
      if (
        settingsOpen || event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.repeat ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
        !generationRuns.current.has(conversationRef.current.id) ||
        document.querySelector("dialog:modal, [popover]:popover-open")
      ) return;
      event.preventDefault();
      event.stopPropagation();
      stopGenerationFromShortcut();
    }
    window.addEventListener("keydown", handleGenerationEscape, true);
    return () => window.removeEventListener("keydown", handleGenerationEscape, true);
  }, [settingsOpen]);

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const active = conversationRef.current;
    if (attachmentQueue.current || checkingAttachments || generationRuns.current.has(active.id)) return;
    const { selected, effort } = selection;
    if (!selected) {
      setStorageError("generation");
      return;
    }
    const markdown = draftEditor.current?.getMarkdown().trim() ?? "";
    const text = hasComposerContent(markdown) ? markdown : "";
    if (!text && !attachments.length) return;
    const list = messageList.current;
    const distanceToBottom = list
      ? list.scrollHeight - list.clientHeight - list.scrollTop
      : Number.POSITIVE_INFINITY;
    const animateMessageEntry = !reducedMotion && shouldAnimateMessageEntry(distanceToBottom);
    stickToBottom.current = true;
    smoothFollow.current = !animateMessageEntry;
    skipNextMessageScroll.current = !animateMessageEntry;
    finalSmoothScroll.current = false;
    sendOrigin.current = null;
    if (animateMessageEntry && composerForm.current && list) {
      sendOrigin.current = captureDraft(composerForm.current, list);
      if (active.messages.length === 0 && sendLifetime.current) fadeWelcome(composerForm.current, sendLifetime.current.signal);
    }

    const requestId = crypto.randomUUID();
    const hasMessageFlight = sendOrigin.current !== null;
    const thinkingEntryDuration = hasMessageFlight
      ? messageFlightDuration(active.messages.length > 0)
      : animateMessageEntry ? 180 : 0;
    const userMessage: Message = {
      role: "user", text, attachments, sentAt: Date.now(),
      model: { providerId: selected.providerId, keyIndex: selected.keyIndex, modelId: selected.modelId, effort },
    };
    const userConversation = appendMessage(active, userMessage);
    const pendingMessage: Message = { role: "assistant", text: "", requestId, streaming: true, connecting: true, modelId: selected.modelId, modelName: selected.name, effort };
    setThinkingEntry({ requestId, durationMs: thinkingEntryDuration });
    const visibleConversation = { ...userConversation, messages: [...userConversation.messages, pendingMessage] };

    conversationRef.current = visibleConversation;
    setConversation(visibleConversation);
    historyRef.current = [visibleConversation, ...historyRef.current.filter((chat) => chat.id !== active.id)];
    setHistory(historyRef.current);
    void saveConversation(userConversation).catch(() => setStorageError("save"));
    setPendingConversations((current) => new Set(current).add(active.id));
    generationRuns.current.set(active.id, { requestId, buffer: "", startedAt: Date.now(), savedAt: Date.now(), modelId: selected.modelId, modelName: selected.name, effort });
    setExitingChat(null);
    setDraft("");
    setAttachmentDraft({ attachments: [], notices: [] });
    draftEditor.current?.setMarkdown("");
    draftEditor.current?.focus();

    const channel = new Channel<GenerationEvent>();
    channel.onmessage = receiveGenerationEvent;
    void prepareGenerationMessages(userConversation.messages).then((requestMessages) => {
      if (generationRuns.current.get(active.id)?.requestId !== requestId) return;
      return invoke("generate_response", {
        conversationId: active.id, requestId,
        providerId: selected.providerId, keyIndex: selected.keyIndex, modelId: selected.modelId,
        effort, streaming: true, messages: requestMessages, onEvent: channel,
      });
    }).catch((error: unknown) => receiveGenerationEvent({
      conversationId: active.id, requestId, kind: "error",
      error: error instanceof Error ? error.message : typeof error === "string" ? error : copy.generation,
    }));
  }


  async function addAttachments(files: File[]) {
    if (attachmentQueue.current) {
      attachmentQueue.current.push(files);
      return;
    }
    const queue = [files];
    attachmentQueue.current = queue;
    setCheckingAttachments(true);
    const existing = attachments.map(({ file }) => file);
    try {
      for (const batch of queue) {
        const { accepted, overflow, duplicate, readError } = await selectAttachments(existing, batch);
        if (attachmentQueue.current !== queue) return;
        existing.push(...accepted);
        const added = accepted.map((file) => ({ id: nextAttachment.current++, file }));
        const batchId = nextAttachmentNotice.current++;
        setAttachmentDraft((current) => {
          const attachments = [...current.attachments, ...added];
          const feedback = { limit: attachments.length >= maxChatAttachments, duplicate, readError };
          const newNotices: AttachmentNotice[] = attachmentNoticeKinds
            .filter((kind) => feedback[kind])
            .map((kind) => ({ id: `${batchId}-${kind}`, kind }));
          const notices = [...current.notices.filter(({ kind }) => !feedback[kind]), ...newNotices];
          return {
            attachments,
            notices: overflow ? notices.map((notice) => notice.kind === "limit" ? { ...notice, overflow: true } : notice) : notices,
          };
        });
      }
    } finally {
      if (attachmentQueue.current === queue) {
        attachmentQueue.current = null;
        setCheckingAttachments(false);
      }
    }
  }

  const dismissAttachmentNotice = useCallback((id: string) => {
    setAttachmentDraft((current) => ({ ...current, notices: current.notices.filter((notice) => notice.id !== id) }));
  }, []);

  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;

    let active = true;
    const refreshProfile = () => {
      if (profileWriting.current) return;
      const revision = ++profileRevision.current;
      const current = () => active && revision === profileRevision.current;
      void invoke<string | null>("profile_avatar").then(
        (source) => { if (current()) setAvatar(source); },
        () => { if (current()) setAvatar(null); },
      );
      void invoke<string | null>("profile_name").then(
        (name) => { if (current()) setProfileName(name); },
        () => { if (current()) setProfileName(null); },
      );
      void invoke<string | null>("profile_email").then(
        (email) => { if (current()) setProfileEmail(email); },
        () => { if (current()) setProfileEmail(null); },
      );
      void invoke<string | null>("profile_occupation").then(
        (occupation) => { if (current()) setProfileOccupation(occupation); },
        () => { if (current()) setProfileOccupation(null); },
      );
      void invoke<string | null>("profile_gender").then(
        (gender) => { if (current()) setProfileGender(gender); },
        () => { if (current()) setProfileGender(null); },
      );
    };
    refreshProfile();
    window.addEventListener("focus", refreshProfile);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshProfile);
    };
  }, []);

  const toggleSidebar = useCallback(() => {
    drag.current = null;
    setResizing(false);
    setCollapsed((value) => !value);
  }, []);

  const startConversationFromShortcut = useEffectEvent(startConversation);

  const openTrayConversation = useEffectEvent((id: string) => {
    const target = (emptyConversation ? [conversation, ...history] : history).find((chat) => chat.id === id)
      ?? historyRef.current.find((chat) => chat.id === id);
    if (!target) return;
    if (settingsOpen) {
      flushSync(() => {
        setSettingsPage(null);
        setProviderEditor(null);
        setCreditsOpen(false);
      });
    }
    setCollapsed(false);
    openConversation(target);
  });

  useEffect(() => {
    function handleSidebarShortcut(event: globalThis.KeyboardEvent) {
      if (
        event.defaultPrevented || event.isComposing || !event.ctrlKey ||
        event.altKey || event.metaKey || event.shiftKey
      ) return;
      const key = event.key.toLowerCase();
      if (key !== "b" && key !== "t") return;
      if (key === "t" && document.querySelector("dialog[open]")) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === "t") startConversationFromShortcut();
      else toggleSidebar();
    }

    window.addEventListener("keydown", handleSidebarShortcut, true);
    return () => window.removeEventListener("keydown", handleSidebarShortcut, true);
  }, [toggleSidebar]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.blur();
    event.currentTarget.setPointerCapture(event.pointerId);
    const handle = event.currentTarget.getBoundingClientRect();
    const startWidth = clampWidth(handle.left + handle.width / 2);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth };
    setPreferredWidth(startWidth);
    setResizing(true);
  }

  function resizeFromPointer(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    setPreferredWidth(clampWidth(current.startWidth + event.clientX - current.startX));
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setResizing(false);
  }

  function resizeFromKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 32 : 8;
    let width: number;
    switch (event.key) {
      case "ArrowLeft": width = sidebarWidth - step; break;
      case "ArrowRight": width = sidebarWidth + step; break;
      case "Home": width = minWidth; break;
      case "End": width = maxWidth; break;
      default: return;
    }
    event.preventDefault();
    setPreferredWidth(clampWidth(width));
  }

  useEffect(() => {
    if (!isTauri()) return;
    const appWindow = getCurrentWindow();
    let active = true;
    function updateMaximized() {
      void appWindow.isMaximized().then((value) => {
        if (active) setMaximized(value);
      }).catch(console.error);
    }
    updateMaximized();
    window.addEventListener("resize", updateMaximized);
    return () => {
      active = false;
      window.removeEventListener("resize", updateMaximized);
    };
  }, []);

  const switchSettingsPage = useCallback((page: SettingsPage) => {
    flushSync(() => {
      setSettingsPage(page);
      setCreditsOpen(false);
      setProviderEditor(null);
    });
    settingsTitle.current?.focus();
  }, []);

  useEffect(() => {
    if (!isTauri()) return;

    let active = true;
    const listener = getCurrentWindow().listen("tray-open-settings", () => {
      if (!active) return;
      setCollapsed(false);
      switchSettingsPage("personal");
    });
    const newChatListener = getCurrentWindow().listen("tray-new-chat", () => {
      if (!active) return;
      setCollapsed(false);
      startConversationFromShortcut();
    });
    const conversationListener = getCurrentWindow().listen<string>("tray-open-conversation", (event) => {
      if (!active) return;
      openTrayConversation(event.payload);
    });
    void listener.catch(console.error);
    void newChatListener.catch(console.error);
    void conversationListener.catch(console.error);
    return () => {
      active = false;
      void listener.then((remove) => remove(), () => {});
      void newChatListener.then((remove) => remove(), () => {});
      void conversationListener.then((remove) => remove(), () => {});
    };
  }, [switchSettingsPage]);

  const trayConversations = (emptyConversation ? [conversation, ...history] : history)
    .filter((chat) => chat.messages.length > 0)
    .slice(0, 5)
    .map((chat) => ({ id: chat.id, title: chat.title || copy.untitledChat }));
  const trayConversationsKey = JSON.stringify(trayConversations);
  useEffect(() => {
    if (!isTauri()) return;
    void invoke("set_tray_conversations", { conversations: trayConversations }).catch(console.error);
  }, [trayConversationsKey]);

  function changeTheme(preference: ThemePreference) {
    setTheme(preference);
    localStorage.setItem("irio.theme", preference);
  }

  function changeLanguage(preference: LanguagePreference) {
    setLanguagePreference(preference);
    localStorage.setItem("irio.language", preference);
  }

  function changeMotion(preference: MotionPreference) {
    setMotionPreference(preference);
    localStorage.setItem("irio.motion", preference);
  }

  function changeDensity(preference: InterfaceDensity) {
    setDensity(preference);
    localStorage.setItem("irio.density", preference);
  }

  function showCredits(open: boolean) {
    flushSync(() => setCreditsOpen(open));
    settingsTitle.current?.focus();
  }

  function showProviderEditor(editor: "edit" | null) {
    flushSync(() => setProviderEditor(editor));
    settingsTitle.current?.focus();
  }

  function returnFromSettings() {
    if (creditsOpen) return showCredits(false);
    flushSync(() => {
      setSettingsPage(null);
      setProviderEditor(null);
    });
    (collapsed ? toggleRef : settingsTrigger).current?.focus();
  }

  useEffect(() => {
    function handleSettingsEscape(event: globalThis.KeyboardEvent) {
      if (
        !settingsOpen || event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
        document.querySelector("dialog:modal, [popover]:popover-open")
      ) return;

      event.preventDefault();
      event.stopPropagation();
      returnFromSettings();
    }

    window.addEventListener("keydown", handleSettingsEscape, true);
    return () => window.removeEventListener("keydown", handleSettingsEscape, true);
  }, [settingsOpen]);

  function handleMouseBack(event: MouseEvent<HTMLDivElement>) {
    if (!settingsOpen || event.button !== 3) return;

    // Claim M4 on mouseup before the webview can navigate its own history.
    event.preventDefault();
    if (document.querySelector("dialog:modal")) return;
    returnFromSettings();
  }

  const desktop = isTauri();
  const maximizeLabel = maximized ? copy.restoreWindow : copy.maximizeWindow;
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? copy.expand : copy.collapse;

  return (
    <div
      className="window-layout"
      data-motion={reducedMotion ? "reduced" : "full"}
      data-density={density}
      data-resizing={resizing}
      data-sidebar-collapsed={collapsed}
      style={{ gridTemplateColumns: `${collapsed ? 0 : sidebarWidth}px minmax(0, 1fr)` }}
      onMouseUpCapture={handleMouseBack}
    >
      <header className="window-titlebar">
        <Button
          ref={toggleRef}
          variant="icon"
          aria-label={toggleLabel}
          data-tooltip={toggleLabel}
          data-tooltip-shortcut="Ctrl+B"
          aria-keyshortcuts="Control+B"
          aria-expanded={!collapsed}
          aria-controls="sidebar-background"
          onClick={toggleSidebar}
        >
          <ToggleIcon aria-hidden="true" />
        </Button>
        {settingsOpen && (
          <Button
            variant="icon"
            aria-label={copy.back}
            data-tooltip={copy.back}
            data-tooltip-shortcut="Esc"
            aria-keyshortcuts="Escape"
            autoFocus
            onClick={returnFromSettings}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
        )}
        <div className="window-drag-region" data-tauri-drag-region>
          {desktop && <BuildStatusIndicator language={language} reducedMotion={reducedMotion} />}
        </div>
        {desktop && (
          <div className="window-controls">
            <button type="button" aria-label={copy.minimizeWindow} data-tooltip={copy.minimizeWindow} onClick={() => void getCurrentWindow().minimize().catch(console.error)}>
              <span className="window-minimize-mark" aria-hidden="true" />
            </button>
            <button type="button" aria-label={maximizeLabel} data-tooltip={maximizeLabel} onClick={() => void getCurrentWindow().toggleMaximize().catch(console.error)}>
              <span className="window-caption-glyph" aria-hidden="true">{maximized ? "\uE923" : "\uE922"}</span>
            </button>
            <button type="button" className="window-close" aria-label={copy.closeWindow} data-tooltip={copy.closeWindow} onClick={() => void getCurrentWindow().close().catch(console.error)}>
              <span className="window-caption-glyph" aria-hidden="true">{"\uE8BB"}</span>
            </button>
          </div>
        )}
      </header>
      <div className="sidebar-background" id="sidebar-background" inert={collapsed}>
        {settingsOpen ? (
          <nav className="settings-navigation" style={{ width: sidebarWidth }} aria-label={copy.settings}>
            {settingsEntries.map(({ id, title, icon: Icon }) => (
              <SettingsEntry
                key={id}
                leading={Icon ? <Icon aria-hidden="true" /> : <UserAvatar src={avatar} size={20} onImageError={() => setAvatar(null)} />}
                aria-current={id === settingsPage ? "page" : undefined}
                aria-controls={id === settingsPage ? `${id}-settings-page` : undefined}
                onClick={() => switchSettingsPage(id)}
              >
                {title[language]}
              </SettingsEntry>
            ))}
          </nav>
        ) : (
          <div className="settings-navigation chat-navigation" style={{ width: sidebarWidth }}>
            <SettingsEntry leading={<SquarePen aria-hidden="true" />}
              aria-keyshortcuts="Control+T" data-tooltip={copy.newChat} data-tooltip-shortcut="Ctrl+T"
              data-tooltip-side="right"
              onClick={startConversation}>
              {copy.newChat}
            </SettingsEntry>
            <SettingsEntry
              ref={settingsTrigger}
              leading={<Settings aria-hidden="true" />}
              onClick={() => switchSettingsPage("personal")}
            >
              {copy.settings}
            </SettingsEntry>
            <nav className="conversation-list" ref={conversationList} aria-label={copy.conversations}>
              {(emptyConversation ? [conversation, ...history] : history).map((chat) => (
                <SettingsEntry key={chat.id} leading={null} aria-current={chat.id === conversation.id ? "page" : undefined}
                  onClick={() => openConversation(chat)}>
                  {chat.title || copy.untitledChat}
                </SettingsEntry>
              ))}
            </nav>
          </div>
        )}
      </div>
      <main id="main-content" className={settingsPage === "providers" ? "settings-content model-provider-content" : settingsOpen ? "settings-content" : "home-page"}>
        {activeSettings ? (
          <section key={activeSettings.id} id={`${activeSettings.id}-settings-page`} className={settingsPage === "providers" ? "settings-page model-provider-page" : "settings-page"} aria-labelledby="settings-title">
            {settingsPage === "providers" ? (
              <Suspense fallback={null}>
                <ProviderSettings
                  language={language}
                  editor={providerEditor}
                  onEditorChange={showProviderEditor}
                  headingRef={settingsTitle}
                />
              </Suspense>
            ) : (
              <header>
                <h1 ref={settingsTitle} id="settings-title" tabIndex={-1}>{creditsOpen ? creditsSettingsTitle[language] : activeSettings.title[language]}</h1>
              </header>
            )}
            {settingsPage === "about" && (
              <Suspense fallback={null}>
                {creditsOpen
                  ? <CreditsSettings language={language} />
                  : <AboutSettings language={language} version={version} onOpenCredits={() => showCredits(true)}
                    onOpenWhatsNew={currentRelease ? () => setWhatsNew({ updated: false }) : undefined} />}
              </Suspense>
            )}
            {settingsPage === "appearance" && (
              <Suspense fallback={null}>
                <AppearanceSettings
                language={language}
                languagePreference={languagePreference}
                onLanguageChange={changeLanguage}
                motionPreference={motionPreference}
                onMotionChange={changeMotion}
                density={density}
                onDensityChange={changeDensity}
                theme={theme}
                onThemeChange={changeTheme}
                />
              </Suspense>
            )}
            {settingsPage === "personal" && (
              <Suspense fallback={null}>
                <PersonalSettings
                language={language}
                name={profileName}
                email={profileEmail}
                occupation={profileOccupation}
                gender={profileGender}
                defaultName={copy.user}
                avatar={avatar}
                onNameChange={setProfileName}
                onEmailChange={setProfileEmail}
                onOccupationChange={setProfileOccupation}
                onGenderChange={setProfileGender}
                onAvatarChange={setAvatar}
                onWriteStateChange={(writing) => {
                  profileWriting.current = writing;
                  if (writing) profileRevision.current++;
                }}
                />
              </Suspense>
            )}
          </section>
        ) : (
          <>
            {(exitingChat ? [exitingChat, conversation] : [conversation]).map((chat) => {
              const leaving = chat === exitingChat;
              return (
                <div key={chat.id} className="home-messages" ref={leaving ? exitingList : messageList}
                  onScroll={(event) => {
                    if (leaving) return;
                    const list = event.currentTarget;
                    if (smoothFollow.current || finalSmoothScroll.current) {
                      stickToBottom.current = true;
                      return;
                    }
                    stickToBottom.current = list.scrollHeight - list.clientHeight - list.scrollTop < 40;
                  }}
                  onCopy={(event) => {
                    const selection = document.getSelection();
                    if (!selection) return;
                    const text = selectedMathSource(selection, event.currentTarget);
                    if (text === null) return;
                    event.preventDefault();
                    event.clipboardData.setData("text/plain", text);
                  }}
                  inert={leaving} aria-hidden={leaving || undefined} role={leaving ? undefined : "log"} aria-label={copy.messages}>
                  <Suspense fallback={null}>
                    {chat.messages.map((message, index) => (
                      <ChatMessage key={index} {...message} language={language} isLatest={index === chat.messages.length - 1}
                        thinkingEntryDurationMs={thinkingEntry && message.role === "assistant" && message.requestId === thinkingEntry.requestId
                          ? thinkingEntry.durationMs : undefined} />
                    ))}
                  </Suspense>
                </div>
              );
            })}
            <form
              ref={composerForm}
              className="home-composer"
              data-empty-conversation={emptyConversation}
              onSubmit={sendMessage}
              onPasteCapture={(event) => {
                if (!(event.target instanceof Element) || !event.target.closest(".composer-editor")) return;
                const files = Array.from(event.clipboardData.files);
                if (!files.length) return;
                event.preventDefault();
                event.stopPropagation();
                void addAttachments(files);
              }}
              onKeyDownCapture={(event) => {
                if (!(event.target instanceof HTMLElement) || !event.target.matches(".composer-editable[contenteditable]")) return;
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) event.currentTarget.requestSubmit();
              }}
            >
              {emptyConversation && <WelcomeGreeting language={language} name={profileName} />}
              <DraftAttachments key={conversation.id + ":" + messages.filter((message) => message.role === "user").length}
                attachments={attachments} language={language} checking={checkingAttachments}
                onRemove={(id) => {
                  if (attachmentQueue.current) return;
                  setAttachmentDraft((current) => ({
                    ...current,
                    attachments: current.attachments.filter((attachment) => attachment.id !== id),
                  }));
                }} />
              <Suspense fallback={<div className="composer-editor" />}>
                <ComposerEditor key={conversation.id} editorRef={draftEditor} markdown={draft} onChange={setDraft} language={language} />
              </Suspense>
              <div className="composer-actions">
                <ComposerAddMenu language={language} atLimit={attachmentLimitReached} checking={checkingAttachments}
                  onFilesSelected={addAttachments} />
                <Suspense fallback={null}>
                  <ModelSelector language={language} selection={selection} onConfigure={() => switchSettingsPage("providers")} />
                </Suspense>
                <Button variant="icon" className="composer-send" type={pendingConversations.has(conversation.id) ? "button" : "submit"}
                  onClick={(event) => {
                    if (pendingConversations.has(conversation.id)) {
                      event.preventDefault();
                      stopCurrentGeneration();
                    }
                  }}
                  aria-label={pendingConversations.has(conversation.id) ? copy.stopGeneration : copy.send}
                  data-tooltip={pendingConversations.has(conversation.id) ? copy.stopGeneration : copy.send}
                  data-tooltip-shortcut={pendingConversations.has(conversation.id) ? "Esc" : "Enter"}
                  aria-keyshortcuts={pendingConversations.has(conversation.id) ? "Escape" : "Enter"}
                  disabled={!pendingConversations.has(conversation.id) && (checkingAttachments || !selection.selected || (!draftHasContent && !attachments.length))}>
                  {pendingConversations.has(conversation.id)
                    ? <Square size={16} strokeWidth={0} fill="currentColor" aria-hidden="true" />
                    : <ArrowUp size={18} aria-hidden="true" />}
                </Button>
              </div>
            </form>
          </>
        )}
      </main>
      {!collapsed && (
        <div
          className="sidebar-resizer"
          role="separator"
          tabIndex={0}
          aria-label={copy.resize}
          aria-controls="sidebar-background"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={sidebarWidth}
          onPointerDown={startDrag}
          onPointerMove={resizeFromPointer}
          onLostPointerCapture={endDrag}
          onKeyDown={resizeFromKeyboard}
        />
      )}
      <Alert notices={storageError ? [{ id: storageError, kind: "storage", message: copy[storageError] }] : notices.map(({ id, kind, overflow }) => ({
        id, kind,
        message: attachmentFeedbackMessage(language, overflow ? "overflow" : kind),
      }))}
        closeLabel={language === "zh" ? "关闭提示" : "Dismiss notification"}
        onDismiss={storageError ? () => setStorageError(null) : dismissAttachmentNotice} />
      <TooltipLayer />
      {whatsNew && currentRelease && (
        <Suspense fallback={null}>
          <WhatsNewDialog key={version} release={currentRelease} language={language}
            previousVersion={previousVersion} reducedMotion={reducedMotion} dark={dark} updated={whatsNew.updated} onDismiss={dismissWhatsNew} />
        </Suspense>
      )}
    </div>
  );
}

export default App;
