import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, KeyboardEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowUp, ChevronLeft, ChevronRight, Copy, Info, Server, Square, UserRound, X } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { version as packageVersion } from "../package.json";
import { ChatMessage } from "./ChatMessage";
import type { Message } from "./ChatMessage";
import type { MDXEditorMethods } from "@mdxeditor/editor";
import { ComposerEditor } from "./ComposerEditor";
import { ProfileMenu } from "./ProfileMenu";
import { PersonalSettings, personalSettingsTitle } from "./PersonalSettings";
import { AboutSettings, CreditsSettings, aboutSettingsTitle, creditsSettingsTitle } from "./AboutSettings";
import { ProviderSettings, providerSettingsTitle } from "./ProviderSettings";
import { interfaceCopy } from "./appearance";
import type { Language } from "./appearance";
import "./App.css";

type ThemePreference = "light" | "dark";

const settingsEntries = [
  { id: "personal", title: personalSettingsTitle, icon: UserRound },
  { id: "providers", title: providerSettingsTitle, icon: Server },
  { id: "about", title: aboutSettingsTitle, icon: Info },
] as const;

type SettingsPage = (typeof settingsEntries)[number]["id"];

function App() {
  const [collapsed, setCollapsed] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [providerEditor, setProviderEditor] = useState<"edit" | null>(null);
  const settingsOpen = settingsPage !== null;
  const activeSettings = settingsEntries.find(({ id }) => id === settingsPage);
  const [maximized, setMaximized] = useState(false);
  const settingsTitle = useRef<HTMLHeadingElement>(null);
  const profileWriting = useRef(false);
  const profileRevision = useRef(0);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const messageList = useRef<HTMLDivElement>(null);
  const draftEditor = useRef<MDXEditorMethods>(null);
  const composerForm = useRef<HTMLFormElement>(null);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileEmail, setProfileEmail] = useState<string | null>(null);
  const [profileOccupation, setProfileOccupation] = useState<string | null>(null);
  const [profileGender, setProfileGender] = useState<string | null>(null);
  const [version, setVersion] = useState(packageVersion);
  const [language] = useState<Language>(() => localStorage.getItem("irio.language") === "en" ? "en" : "zh");
  const [theme, setTheme] = useState<ThemePreference | null>(() => {
    const saved = localStorage.getItem("irio.theme");
    return saved === "dark" || saved === "light" ? saved : null;
  });
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const dark = theme === null ? systemDark : theme === "dark";
  const copy = interfaceCopy[language];
  const [resizing, setResizing] = useState(false);
  const [toggleVisible, setToggleVisible] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const [preferredWidth, setPreferredWidth] = useState(260);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const maxWidth = Math.min(480, Math.floor(windowWidth / 2));
  const minWidth = Math.min(144, maxWidth);
  const clampWidth = (width: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
  const sidebarWidth = collapsed ? 0 : clampWidth(preferredWidth);

  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark-theme", dark);
  }, [dark]);

  useEffect(() => {
    if (theme === null) return;
    localStorage.setItem("irio.theme", theme);
    if (isTauri()) void getCurrentWindow().setTheme(theme).catch(console.error);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

  useEffect(() => {
    if (isTauri()) void getVersion().then(setVersion).catch(console.error);
  }, []);

  useEffect(() => {
    const list = messageList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, settingsOpen]);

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
  }, [settingsOpen]);

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draftEditor.current?.getMarkdown().trim() ?? "";
    if (!text) return;
    const message: Message = { role: "user", text, sentAt: Date.now() };
    setMessages((previous) => [...previous, message]);
    setDraft("");
    draftEditor.current?.setMarkdown("");
    draftEditor.current?.focus();
  }

  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", updateWidth);
    return () => {
      window.removeEventListener("resize", updateWidth);
      window.clearTimeout(hideTimer.current);
    };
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

  const resetToggleOffset = useCallback(() => {
    const toggle = toggleRef.current;
    toggle?.style.removeProperty("--pointer-x");
    toggle?.style.removeProperty("--pointer-y");
  }, []);

  const toggleSidebar = useCallback(() => {
    resetToggleOffset();
    setCollapsed((value) => !value);
  }, [resetToggleOffset]);

  useEffect(() => {
    function handleSidebarShortcut(event: globalThis.KeyboardEvent) {
      if (
        event.defaultPrevented || event.isComposing || !event.ctrlKey ||
        event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== "b"
      ) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      toggleSidebar();
    }

    window.addEventListener("keydown", handleSidebarShortcut, true);
    return () => window.removeEventListener("keydown", handleSidebarShortcut, true);
  }, [toggleSidebar]);

  function followPointer(event: PointerEvent<HTMLDivElement>) {
    const toggle = toggleRef.current;
    if (!toggle || drag.current || event.pointerType !== "mouse") return;

    const bounds = toggle.getBoundingClientRect();
    const x = event.clientX - (bounds.left + bounds.width / 2);
    const y = event.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.hypot(x, y);
    const radius = 64;
    if (distance >= radius) {
      resetToggleOffset();
      return;
    }

    // The visual moves while the hit area stays fixed.
    const scale = (16 / radius) * (1 - distance / radius);
    toggle.style.setProperty("--pointer-x", `${x * scale}px`);
    toggle.style.setProperty("--pointer-y", `${y * scale}px`);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.blur();
    resetToggleOffset();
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

  function showToggle() {
    window.clearTimeout(hideTimer.current);
    setToggleVisible(true);
  }

  function delayToggleHide() {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setToggleVisible(false), 250);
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

  function switchSettingsPage(page: SettingsPage) {
    flushSync(() => {
      setSettingsPage(page);
      setCreditsOpen(false);
      setProviderEditor(null);
    });
    settingsTitle.current?.focus();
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
    if (providerEditor) return showProviderEditor(null);
    flushSync(() => setSettingsPage(null));
    (collapsed ? toggleRef : profileTrigger).current?.focus();
  }

  const desktop = isTauri();
  const MaximizeIcon = maximized ? Copy : Square;
  const maximizeLabel = maximized ? copy.restoreWindow : copy.maximizeWindow;
  const ToggleIcon = collapsed ? ChevronRight : ChevronLeft;

  return (
    <div
      className="window-layout"
      data-resizing={resizing}
      data-sidebar-collapsed={collapsed}
      style={{ gridTemplateColumns: `${sidebarWidth}px minmax(0, 1fr)`, "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
      onPointerMove={followPointer}
      onPointerLeave={resetToggleOffset}
    >
      <header className="window-titlebar">
        {settingsOpen && (
          <button
            className="icon-button titlebar-back"
            type="button"
            aria-label={copy.back}
            title={copy.back}
            autoFocus
            onClick={returnFromSettings}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}
        <span className="window-caption" data-tauri-drag-region>{document.title}</span>
        {desktop && (
          <div className="window-controls">
            <button type="button" aria-label={copy.minimizeWindow} title={copy.minimizeWindow} onClick={() => void getCurrentWindow().minimize().catch(console.error)}>
              <span className="window-minimize-mark" aria-hidden="true" />
            </button>
            <button type="button" aria-label={maximizeLabel} title={maximizeLabel} onClick={() => void getCurrentWindow().toggleMaximize().catch(console.error)}>
              <MaximizeIcon size={12} aria-hidden="true" />
            </button>
            <button type="button" className="window-close" aria-label={copy.closeWindow} title={copy.closeWindow} onClick={() => void getCurrentWindow().close().catch(console.error)}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>
      <div className="sidebar-background" id="sidebar-background" inert={collapsed}>
        {settingsOpen && !collapsed && (
          <nav className="settings-navigation" aria-label={copy.settings}>
            {settingsEntries.map(({ id, title, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="settings-entry"
                aria-current={id === settingsPage ? "page" : undefined}
                aria-controls={id === settingsPage ? `${id}-settings-page` : undefined}
                onClick={() => switchSettingsPage(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{title[language]}</span>
              </button>
            ))}
          </nav>
        )}
        {!settingsOpen && !collapsed && (
          <ProfileMenu
            triggerRef={profileTrigger}
            avatar={avatar}
            name={profileName ?? copy.user}
            version={version}
            language={language}
            dark={dark}
            onAvatarError={() => setAvatar(null)}
            onToggleDark={() => setTheme(dark ? "light" : "dark")}
            onSettings={() => setSettingsPage("personal")}
          />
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
            <div className="home-messages" ref={messageList} role="log" aria-label={copy.messages}>
              {messages.map((message, index) => (
                <ChatMessage key={index} {...message} language={language} />
              ))}
            </div>
            <form
              ref={composerForm}
              className="home-composer"
              onSubmit={sendMessage}
              onKeyDownCapture={(event) => {
                if (!(event.target instanceof HTMLElement) || !event.target.matches(".composer-editable[contenteditable]")) return;
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) event.currentTarget.requestSubmit();
              }}
            >
              <ComposerEditor editorRef={draftEditor} markdown={draft} onChange={setDraft} language={language} />
              <button className="icon-button composer-send" type="submit" aria-label={copy.send} title={copy.send} disabled={!draft.trim()}>
                <ArrowUp size={18} aria-hidden="true" />
              </button>
            </form>
          </>
        )}
      </main>
      <div
        className="sidebar-handle"
        data-toggle-visible={toggleVisible}
        onPointerEnter={showToggle}
        onPointerLeave={delayToggleHide}
      >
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
        <button
          ref={toggleRef}
          type="button"
          className="sidebar-toggle"
          aria-label={collapsed ? copy.expand : copy.collapse}
          aria-keyshortcuts="Control+B"
          aria-expanded={!collapsed}
          aria-controls="sidebar-background"
          onClick={toggleSidebar}
        >
          <span className="sidebar-toggle-face">
            <ToggleIcon size={16} aria-hidden="true" />
          </span>
        </button>
      </div>
    </div>
  );
}

export default App;
