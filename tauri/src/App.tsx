import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { ChevronLeft, ChevronRight, UserRound } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import "./App.css";

function App() {
  const [collapsed, setCollapsed] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("用户");
  const [resizing, setResizing] = useState(false);
  const [toggleVisible, setToggleVisible] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const [preferredWidth, setPreferredWidth] = useState(240);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const maxWidth = Math.min(480, Math.floor(windowWidth / 2));
  const minWidth = Math.min(144, maxWidth);
  const clampWidth = (width: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
  const sidebarWidth = collapsed ? 0 : clampWidth(preferredWidth);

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
      void invoke<string | null>("profile_avatar").then(
        (source) => { if (active) setAvatar(source); },
        () => { if (active) setAvatar(null); },
      );
      void invoke<string | null>("profile_name").then(
        (name) => { if (active) setProfileName(name ?? "用户"); },
        () => { if (active) setProfileName("用户"); },
      );
    };
    refreshProfile();
    window.addEventListener("focus", refreshProfile);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshProfile);
    };
  }, []);

  function resetToggleOffset() {
    const toggle = toggleRef.current;
    toggle?.style.removeProperty("--pointer-x");
    toggle?.style.removeProperty("--pointer-y");
  }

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

  function toggleSidebar() {
    resetToggleOffset();
    setCollapsed((value) => !value);
  }

  const ToggleIcon = collapsed ? ChevronRight : ChevronLeft;

  return (
    <div
      className="window-layout"
      data-resizing={resizing}
      style={{ gridTemplateColumns: `${sidebarWidth}px minmax(0, 1fr)` }}
      onPointerMove={followPointer}
      onPointerLeave={resetToggleOffset}
    >
      <div className="sidebar-background" id="sidebar-background" aria-hidden={collapsed}>
        <div className="sidebar-profile">
          <div className="sidebar-avatar">
            {avatar ? (
              <img src={avatar} alt="用户头像" onError={() => setAvatar(null)} />
            ) : (
              <span role="img" aria-label="默认用户头像">
                <UserRound size={16} aria-hidden="true" />
              </span>
            )}
          </div>
          <span className="sidebar-profile-name" title={profileName}>{profileName}</span>
        </div>
      </div>
      <main />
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
            aria-label="调整侧边栏宽度"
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
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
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
