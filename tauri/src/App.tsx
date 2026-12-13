import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowUp, Info, Palette, PanelLeftClose, PanelLeftOpen, Server, Settings, SquarePen } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { version as packageVersion } from "../package.json";
import { captureDraft, flyMessage } from "./messageSendMotion";
import { captureConversationList } from "./conversationListMotion";
import { ChatMessage } from "./ChatMessage";
import { ModelSelector, useModelSelection } from "./ModelSelector";
import { appendMessage, loadConversations, newConversation, saveConversation } from "./conversations";
import type { Conversation } from "./conversations";
import type { Message } from "./ChatMessage";
import { ComposerAddMenu, DraftAttachments } from "./ChatAttachments";
import { attachmentFeedbackMessage } from "./attachmentCopy";
import type { ChatAttachment } from "./ChatAttachments";
import { maxChatAttachments, selectAttachments } from "./attachmentSelection";
import type { AttachmentFeedback } from "./attachmentSelection";
import type { MDXEditorMethods } from "@mdxeditor/editor";
import { ComposerEditor } from "./ComposerEditor";
import { hasComposerContent } from "./composerContent";
import { Alert, Button, SettingsEntry, TooltipLayer, UserAvatar } from "./components";
import { PersonalSettings, personalSettingsTitle } from "./PersonalSettings";
import { AppearanceSettings, appearanceSettingsTitle } from "./AppearanceSettings";
import { AboutSettings, CreditsSettings, aboutSettingsTitle, creditsSettingsTitle } from "./AboutSettings";
import { ProviderSettings, providerSettingsTitle } from "./ProviderSettings";
import { interfaceCopy, readSystemLanguage } from "./appearance";
import type { InterfaceDensity, Language, LanguagePreference, MotionPreference, ThemePreference } from "./appearance";
import "./App.css";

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
  const [history, setHistory] = useState<Conversation[]>([]);
  const [storageError, setStorageError] = useState<"load" | "save" | null>(null);
  const drafts = useRef(new Map<string, { text: string; attachments: ChatAttachment[] }>());
  const conversationList = useRef<HTMLElement>(null);
  const playListMotion = useRef<ReturnType<typeof captureConversationList>>(undefined);
  const { messages } = conversation;
  const emptyConversation = messages.length === 0;
  const messageList = useRef<HTMLDivElement>(null);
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
    if (isTauri()) void getVersion().then(setVersion).catch(console.error);
  }, []);

  useEffect(() => {
    const composer = composerForm.current;
    const list = messageList.current;
    if (!composer || !list) return;

    const observer = new ResizeObserver(() => {
      const atBottom = list.scrollHeight - list.clientHeight - list.scrollTop <= 1;
      list.style.setProperty("--composer-height", `${composer.offsetHeight}px`);
      if (atBottom) list.scrollTop = list.scrollHeight;
    });
    observer.observe(composer);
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
    list.scrollTop = list.scrollHeight;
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
  }, [messages, settingsOpen]);

  useEffect(() => {
    let active = true;
    loadConversations().then((saved) => {
      if (!active) return;
      setHistory((current) => {
        const ids = new Set(current.map((chat) => chat.id));
        return [...current, ...saved.filter((chat) => !ids.has(chat.id))];
      });
    }).catch(() => { if (active) setStorageError("load"); });
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    conversationList.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    playListMotion.current?.();
    playListMotion.current = undefined;
  }, [conversation, settingsOpen]);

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
    flushSync(() => {
      setCheckingAttachments(false);
      setExitingChat(!reducedMotion && !settingsOpen && !next.messages.length ? conversation : null);
      setConversation(next);
      setDraft(saved?.text ?? "");
      setAttachmentDraft({ attachments: saved?.attachments ?? [], notices: [] });
    });
    draftEditor.current?.focus();
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (attachmentQueue.current || checkingAttachments) return;
    const markdown = draftEditor.current?.getMarkdown().trim() ?? "";
    const text = hasComposerContent(markdown) ? markdown : "";
    if (!text && !attachments.length) return;
    if (!reducedMotion && composerForm.current && messageList.current) {
      sendOrigin.current = captureDraft(composerForm.current, messageList.current);
      if (emptyConversation && sendLifetime.current) fadeWelcome(composerForm.current, sendLifetime.current.signal);
    }
    const { selected, effort } = selection;
    const message: Message = {
      role: "user", text, attachments, sentAt: Date.now(),
      model: selected && { providerId: selected.providerId, keyIndex: selected.keyIndex, modelId: selected.modelId, effort },
    };
    const updated = appendMessage(conversation, message);
    setExitingChat(null);
    if (emptyConversation || history[0]?.id !== conversation.id) {
      playListMotion.current = captureConversationList(conversationList.current);
    }
    setConversation(updated);
    setHistory((current) => [updated, ...current.filter((chat) => chat.id !== updated.id)]);
    void saveConversation(updated).catch(() => setStorageError("save"));
    setDraft("");
    setAttachmentDraft({ attachments: [], notices: [] });
    draftEditor.current?.setMarkdown("");
    draftEditor.current?.focus();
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
    void listener.catch(console.error);
    return () => {
      active = false;
      void listener.then((remove) => remove(), () => {});
    };
  }, [switchSettingsPage]);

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
        <div className="window-drag-region" data-tauri-drag-region />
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
              <ProviderSettings
                language={language}
                editor={providerEditor}
                onEditorChange={showProviderEditor}
                headingRef={settingsTitle}
              />
            ) : (
              <header>
                <h1 ref={settingsTitle} id="settings-title" tabIndex={-1}>{creditsOpen ? creditsSettingsTitle[language] : activeSettings.title[language]}</h1>
              </header>
            )}
            {settingsPage === "about" && (creditsOpen
              ? <CreditsSettings language={language} />
              : <AboutSettings language={language} version={version} onOpenCredits={() => showCredits(true)} />)}
            {settingsPage === "appearance" && (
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
            )}
            {settingsPage === "personal" && (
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
            )}
          </section>
        ) : (
          <>
            {(exitingChat ? [exitingChat, conversation] : [conversation]).map((chat) => {
              const leaving = chat === exitingChat;
              return (
                <div key={chat.id} className="home-messages" ref={leaving ? exitingList : messageList}
                  inert={leaving} aria-hidden={leaving || undefined} role={leaving ? undefined : "log"} aria-label={copy.messages}>
                  {chat.messages.map((message, index) => (
                    <ChatMessage key={index} {...message} language={language} />
                  ))}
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
              <DraftAttachments key={conversation.id + ":" + messages.length}
                attachments={attachments} language={language} checking={checkingAttachments}
                onRemove={(id) => {
                  if (attachmentQueue.current) return;
                  setAttachmentDraft((current) => ({
                    ...current,
                    attachments: current.attachments.filter((attachment) => attachment.id !== id),
                  }));
                }} />
              <ComposerEditor key={conversation.id} editorRef={draftEditor} markdown={draft} onChange={setDraft} language={language} />
              <div className="composer-actions">
                <ComposerAddMenu language={language} atLimit={attachmentLimitReached} checking={checkingAttachments}
                  onFilesSelected={addAttachments} />
                <ModelSelector language={language} selection={selection} onConfigure={() => switchSettingsPage("providers")} />
                <Button variant="icon" className="composer-send" type="submit" aria-label={copy.send} data-tooltip={copy.send}
                  disabled={checkingAttachments || (!draftHasContent && !attachments.length)}>
                  <ArrowUp size={18} aria-hidden="true" />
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
    </div>
  );
}

export default App;
