import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, SettingsCard, SettingsDropdown, SettingsRow, UserAvatar } from "./components";
import type { Language } from "./appearance";

export const personalSettingsTitle = { zh: "个人", en: "Personal" };

const labels = {
  zh: { name: "名称", email: "个人邮箱", occupation: "职业", gender: "性别", male: "男", female: "女", blank: "留空", change: "更换头像", remove: "移除头像", avatar: "头像", saving: "正在保存…", saved: "已保存", failed: "保存失败，请重试。", invalid: "请选择不超过 32 MB 的有效 PNG、JPEG 或 WebP 图片。", desktop: "请在桌面客户端中修改个人资料。", hint: "留空将使用默认名称。" },
  en: { name: "Name", email: "Personal email", occupation: "Occupation", gender: "Gender", male: "Male", female: "Female", blank: "Leave blank", change: "Change avatar", remove: "Remove avatar", avatar: "Avatar", saving: "Saving…", saved: "Saved", failed: "Could not save. Try again.", invalid: "Choose a valid PNG, JPEG, or WebP image up to 32 MB.", desktop: "Open the desktop app to edit your profile.", hint: "Leave blank to use the default name." },
};

const genderOptions = ["male", "female", ""] as const;

type TextField = "name" | "email" | "occupation";
type SaveNotice = { id: string; field: TextField | "gender" | "avatar"; result: "saved" | "failed" | "invalid" };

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
  const [savingFields, setSavingFields] = useState<Partial<Record<TextField, boolean>>>({});
  const [notice, setNotice] = useState<SaveNotice | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const revisions = useRef<Record<TextField, number>>({ name: 0, email: 0, occupation: 0 });
  const writeQueues = useRef<Partial<Record<TextField, Promise<void>>>>({});
  const activeWrites = useRef(0);
  const writeStateChange = useRef(onWriteStateChange);
  writeStateChange.current = onWriteStateChange;
  const desktop = isTauri();
  const normalizedGender = gender?.toLowerCase();
  const genderOption = normalizedGender === "male" || normalizedGender === "男" ? "male"
    : normalizedGender === "female" || normalizedGender === "女" ? "female" : "";

  function beginProfileWrite() {
    activeWrites.current++;
    if (activeWrites.current === 1) writeStateChange.current(true);
  }

  function endProfileWrite() {
    activeWrites.current = Math.max(0, activeWrites.current - 1);
    if (activeWrites.current === 0) writeStateChange.current(false);
  }

  useEffect(() => {
    if (notice?.result !== "saved") return;

    const timeout = window.setTimeout(() => {
      setNotice((current) => current === notice ? null : current);
    }, 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!desktop) return;

    const timers: number[] = [];
    const fields: Array<[TextField, (value: string | null) => void]> = [
      ["name", onNameChange],
      ["email", onEmailChange],
      ["occupation", onOccupationChange],
    ];

    for (const [field, onChange] of fields) {
      const value = drafts[field];
      if (value === undefined) continue;

      const revision = revisions.current[field];
      timers.push(window.setTimeout(() => {
        setSavingFields((current) => ({ ...current, [field]: true }));
        setNotice(null);
        const previous = writeQueues.current[field] ?? Promise.resolve();
        const write = previous.then(async () => {
          if (revisions.current[field] !== revision) return;

          beginProfileWrite();
          try {
            const savedValue = await invoke<string | null>(`save_profile_${field}`, { [field]: value });
            if (revisions.current[field] !== revision) return;

            onChange(savedValue);
            setDrafts((current) => {
              if (revisions.current[field] !== revision) return current;
              const next = { ...current };
              delete next[field];
              return next;
            });
            setNotice({ id: crypto.randomUUID(), field, result: "saved" });
          } catch {
            if (revisions.current[field] === revision) setNotice({ id: crypto.randomUUID(), field, result: "failed" });
          } finally {
            endProfileWrite();
            if (revisions.current[field] === revision) {
              setSavingFields((current) => ({ ...current, [field]: false }));
            }
          }
        });
        writeQueues.current[field] = write;
      }, 400));
    }

    return () => timers.forEach(window.clearTimeout);
  }, [desktop, drafts, onEmailChange, onNameChange, onOccupationChange]);

  async function save(field: SaveNotice["field"], operation: () => Promise<void | "invalid">) {
    setBusy(true);
    setNotice(null);
    beginProfileWrite();
    try {
      const result = (await operation()) ?? "saved";
      if (result !== "saved") setNotice({ id: crypto.randomUUID(), field, result });
    } catch {
      setNotice({ id: crypto.randomUUID(), field, result: "failed" });
    } finally {
      endProfileWrite();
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

  function renderTextField(field: TextField, savedValue: string | null) {
    const isName = field === "name";
    const isEmail = field === "email";
    const inputId = `personal-${field}`;
    const labelId = `${inputId}-label`;
    const statusId = `${inputId}-save-status`;
    const value = drafts[field] ?? savedValue ?? "";
    const showSaving = savingFields[field] === true;
    const showSaved = notice?.field === field && notice.result === "saved" && drafts[field] === undefined;
    const description = [isName && "personal-name-hint", (showSaving || showSaved) && statusId].filter(Boolean).join(" ");

    return (
      <div className="personal-row personal-text-form">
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
            onChange={(event) => {
              const nextValue = event.target.value;
              revisions.current[field]++;
              setDrafts((current) => ({ ...current, [field]: nextValue }));
              setSavingFields((current) => ({ ...current, [field]: false }));
              setNotice((current) => current?.field === field ? null : current);
            }}
          />
          {(showSaving || showSaved) && (
            <span id={statusId} className="personal-name-save-hint" role="status">
              {showSaving ? copy.saving : showSaved ? (
                <>
                  <Check size={14} aria-hidden="true" />
                  {copy.saved}
                </>
              ) : null}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="personal-settings">
      {!desktop && <p className="personal-hint">{copy.desktop}</p>}
      <SettingsCard>
        <SettingsRow label={<span className="personal-field-label">{copy.avatar}</span>}>
          <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) saveAvatar(file);
          }} />
          {avatar && <Button disabled={!desktop || busy} onClick={() => void save("avatar", async () => {
            await invoke("remove_profile_avatar");
            onAvatarChange(null);
          })}>{copy.remove}</Button>}
          <UserAvatar
            src={avatar}
            size={42}
            label={copy.change}
            disabled={!desktop || busy}
            onClick={() => picker.current?.click()}
            onImageError={() => onAvatarChange(null)}
          />
        </SettingsRow>
        {renderTextField("name", name)}
        {renderTextField("email", email)}
        {renderTextField("occupation", occupation)}
        <div className="personal-row personal-text-form">
          <span id="personal-gender-label" className="personal-field-label">{copy.gender}</span>
          <SettingsDropdown
            id="personal-gender" labelId="personal-gender-label" value={genderOption} options={genderOptions}
            labelFor={(option) => copy[option || "blank"]} disabled={!desktop} busy={busy}
            onChange={(option) => void save("gender", async () => {
              onGenderChange(await invoke<string | null>("save_profile_gender", { gender: option }));
            })}
          />
        </div>
      </SettingsCard>
      <Alert notices={notice && notice.result !== "saved" ? [{
        id: notice.id, kind: notice.result, message: copy[notice.result],
      }] : []} closeLabel={language === "zh" ? "关闭提示" : "Dismiss notification"}
        onDismiss={(id) => setNotice((current) => current?.id === id ? null : current)} />
    </div>
  );
}
