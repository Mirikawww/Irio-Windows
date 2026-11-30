import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, ChevronsUpDown, CornerDownLeft, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Language } from "./appearance";

export const personalSettingsTitle = { zh: "个人", en: "Personal" };

const labels = {
  zh: { name: "名称", email: "个人邮箱", occupation: "职业", gender: "性别", male: "男", female: "女", blank: "留空", saveHint: "保存", change: "更换头像", remove: "移除头像", avatar: "头像", saved: "已保存", failed: "保存失败，请重试。", invalid: "请选择不超过 32 MB 的有效 PNG、JPEG 或 WebP 图片。", desktop: "请在桌面客户端中修改个人资料。", hint: "留空将使用默认名称。" },
  en: { name: "Name", email: "Personal email", occupation: "Occupation", gender: "Gender", male: "Male", female: "Female", blank: "Leave blank", saveHint: "to save", change: "Change avatar", remove: "Remove avatar", avatar: "Avatar", saved: "Saved", failed: "Could not save. Try again.", invalid: "Choose a valid PNG, JPEG, or WebP image up to 32 MB.", desktop: "Open the desktop app to edit your profile.", hint: "Leave blank to use the default name." },
};

const genderOptions = ["male", "female", ""] as const;
type GenderOption = (typeof genderOptions)[number];
type GenderMenuExit = { selected: GenderOption; hovered: number; focused: number };

type TextField = "name" | "email" | "occupation";
type SaveNotice = { field: TextField | "gender" | "avatar"; result: "saved" | "failed" | "invalid" };

type Props = {
  language: Language;
  name: string | null;
  email: string | null;
  occupation: string | null;
  gender: string | null;
  defaultName: string;
  avatar: string | null;
  onNameChange: (name: string | null) => void;
  onEmailChange: (email: string | null) => void;
  onOccupationChange: (occupation: string | null) => void;
  onGenderChange: (gender: string | null) => void;
  onAvatarChange: (avatar: string | null) => void;
  onWriteStateChange: (writing: boolean) => void;
};

async function avatarPng(file: File) {
  if (!file.size || file.size > 32 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Unsupported avatar");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    const edge = Math.min(bitmap.width, bitmap.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, 256, 256);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export function PersonalSettings({ language, name, email, occupation, gender, defaultName, avatar, onNameChange, onEmailChange, onOccupationChange, onGenderChange, onAvatarChange, onWriteStateChange }: Props) {
  const copy = labels[language];
  const [drafts, setDrafts] = useState<Partial<Record<TextField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SaveNotice | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const genderTrigger = useRef<HTMLButtonElement>(null);
  const [genderMenuExit, setGenderMenuExit] = useState<GenderMenuExit | null>(null);
  const desktop = isTauri();
  const normalizedGender = gender?.toLowerCase();
  const genderOption = normalizedGender === "male" || normalizedGender === "男" ? "male"
    : normalizedGender === "female" || normalizedGender === "女" ? "female" : "";
  const menuGenderOption = genderMenuExit?.selected ?? genderOption;

  useEffect(() => {
    if (notice?.result !== "saved" || notice.field === "avatar") return;

    const timeout = window.setTimeout(() => {
      setNotice((current) => current === notice ? null : current);
    }, 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function save(field: SaveNotice["field"], operation: () => Promise<void | "invalid">) {
    setBusy(true);
    setNotice(null);
    onWriteStateChange(true);
    try {
      const result = (await operation()) ?? "saved";
      if (field !== "gender" || result !== "saved") setNotice({ field, result });
    } catch {
      setNotice({ field, result: "failed" });
    } finally {
      onWriteStateChange(false);
      setBusy(false);
    }
  }

  function saveAvatar(file: File) {
    if (!desktop || busy) return;
    void save("avatar", async () => {
      let image: string;
      try {
        image = await avatarPng(file);
      } catch {
        return "invalid";
      }
      await invoke("save_profile_avatar", { image });
      onAvatarChange(image);
    });
  }

  function renderTextField(field: TextField, savedValue: string | null, onChange: (value: string | null) => void) {
    const isName = field === "name";
    const isEmail = field === "email";
    const inputId = `personal-${field}`;
    const labelId = `${inputId}-label`;
    const statusId = `${inputId}-save-hint`;
    const value = drafts[field] ?? savedValue ?? "";
    const changed = value !== (savedValue ?? "");
    const showSaveHint = desktop && changed && !busy;
    const showSaved = notice?.field === field && notice.result === "saved" && !changed;
    const description = [isName && "personal-name-hint", showSaveHint && statusId].filter(Boolean).join(" ");

    function submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (!showSaveHint) return;
      void save(field, async () => {
        onChange(await invoke<string | null>(`save_profile_${field}`, { [field]: value }));
        setDrafts((current) => {
          const next = { ...current };
          delete next[field];
          return next;
        });
      });
    }

    return (
      <form className="personal-row personal-text-form" autoComplete="off" onSubmit={submit}>
        <div>
          <span id={labelId} className="personal-field-label">{copy[field]}</span>
          {isName && <p id="personal-name-hint" className="personal-hint">{copy.hint}</p>}
        </div>
        <div className="personal-text-actions">
          <input
            id={inputId}
            aria-labelledby={labelId}
            type={isEmail ? "email" : "text"}
            autoComplete="off"
            maxLength={isEmail ? 254 : isName ? 32 : 64}
            value={value}
            placeholder={isName ? defaultName : undefined}
            aria-describedby={description || undefined}
            disabled={!desktop}
            readOnly={busy}
            onChange={(event) => {
              const nextValue = event.target.value;
              setDrafts((current) => ({ ...current, [field]: nextValue }));
              setNotice((current) => current?.field === field ? null : current);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              if (!event.repeat && showSaveHint) event.currentTarget.form?.requestSubmit();
            }}
          />
          {(showSaveHint || showSaved) && (
            <span id={statusId} className="personal-name-save-hint" role="status">
              {showSaved ? (
                <>
                  <Check size={14} aria-hidden="true" />
                  {copy.saved}
                </>
              ) : (
                <>
                  <kbd className="personal-enter-key">
                    <span className="personal-enter-key-face">
                      <CornerDownLeft size={13} role="img" aria-label="Enter" />
                    </span>
                  </kbd>
                  {copy.saveHint}
                </>
              )}
            </span>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="personal-settings">
      {!desktop && <p className="personal-hint">{copy.desktop}</p>}
      <div className="personal-card">
        <div className="personal-row">
          <span className="personal-field-label">{copy.avatar}</span>
          <div className="personal-actions">
            <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) saveAvatar(file);
            }} />
            {avatar && <button type="button" className="personal-button" disabled={!desktop || busy} onClick={() => void save("avatar", async () => {
              await invoke("remove_profile_avatar");
              onAvatarChange(null);
            })}>{copy.remove}</button>}
            <button
              type="button"
              className="sidebar-avatar personal-avatar"
              aria-label={copy.change}
              title={copy.change}
              disabled={!desktop || busy}
              onClick={() => picker.current?.click()}
            >
              {avatar ? <img src={avatar} alt="" onError={() => onAvatarChange(null)} /> : <UserRound size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {renderTextField("name", name, onNameChange)}
        {renderTextField("email", email, onEmailChange)}
        {renderTextField("occupation", occupation, onOccupationChange)}
        <div className="personal-row personal-text-form">
          <span id="personal-gender-label" className="personal-field-label">{copy.gender}</span>
          <button
            ref={genderTrigger}
            id="personal-gender"
            className="personal-gender-trigger"
            type="button"
            popoverTarget="personal-gender-menu"
            aria-haspopup="menu"
            aria-labelledby="personal-gender-label personal-gender-value"
            disabled={!desktop}
            aria-disabled={busy || undefined}
            onClick={(event) => { if (busy) event.preventDefault(); }}
          >
            <span id="personal-gender-value">{copy[genderOption || "blank"]}</span>
            <ChevronsUpDown size={12} aria-hidden="true" />
          </button>
          <div
            id="personal-gender-menu"
            className="personal-gender-menu"
            popover="auto"
            data-selected={genderOptions.indexOf(menuGenderOption)}
            role="menu"
            aria-labelledby="personal-gender-label"
            onBeforeToggle={(event) => {
              const menu = event.currentTarget;
              if (event.newState === "open") {
                setGenderMenuExit(null);
                menu.style.removeProperty("--gender-menu-exit-top");
                menu.style.removeProperty("--gender-menu-exit-left");
                menu.style.removeProperty("--gender-menu-exit-width");
              } else {
                // Keep the visible state stable until the close transition ends.
                const options = Array.from(menu.querySelectorAll("button"));
                setGenderMenuExit({
                  selected: genderOption,
                  hovered: options.findIndex((option) => option.matches(":hover")),
                  focused: options.findIndex((option) => option.matches(":focus-visible")),
                });
                const { top, left, width } = menu.getBoundingClientRect();
                menu.style.setProperty("--gender-menu-exit-top", `${top}px`);
                menu.style.setProperty("--gender-menu-exit-left", `${left}px`);
                menu.style.setProperty("--gender-menu-exit-width", `${width}px`);
              }
            }}
            onToggle={(event) => {
              if (event.newState === "open") {
                event.currentTarget.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
              }
            }}
            onKeyDown={(event) => {
              const key = event.key;
              if (key === "Escape") {
                event.preventDefault();
                event.currentTarget.hidePopover();
                genderTrigger.current?.focus();
                return;
              }
              if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
              event.preventDefault();
              const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
              const index = options.findIndex((option) => option === document.activeElement);
              const next = key === "Home" ? 0 : key === "End" ? options.length - 1
                : (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
              options[next]?.focus();
            }}
          >
            {genderOptions.map((option, index) => (
              <button
                key={option}
                type="button"
                role="menuitemradio"
                aria-checked={option === menuGenderOption}
                data-exit-hover={genderMenuExit?.hovered === index || undefined}
                data-exit-focus={genderMenuExit?.focused === index || undefined}
                tabIndex={-1}
                onClick={(event) => {
                  if (busy) return;
                  event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
                  genderTrigger.current?.focus();
                  if (option === genderOption) return;
                  void save("gender", async () => {
                    onGenderChange(await invoke<string | null>("save_profile_gender", { gender: option }));
                  });
                }}
              >
                <span aria-hidden="true">
                  {option === menuGenderOption && <Check size={14} />}
                </span>
                <span>{copy[option || "blank"]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="personal-hint personal-notice" role="status">{notice && (notice.field === "avatar" || notice.result !== "saved") && copy[notice.result]}</p>
    </div>
  );
}
