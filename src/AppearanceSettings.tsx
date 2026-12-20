import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { interfaceCopy } from "./appearance";
import type { InterfaceDensity, Language, LanguagePreference, MotionPreference, ThemePreference } from "./appearance";
import { SettingsCard, SettingsDropdown, SettingsRow, Switch, ThemeSelector } from "./components";

export const appearanceSettingsTitle = { zh: "外观", en: "Appearance" };

const labels = {
  zh: { theme: "主题", system: "跟随系统", manual: "手动", light: "浅色", dark: "深色" },
  en: { theme: "Theme", system: "System", manual: "Manual", light: "Light", dark: "Dark" },
};
const languageOptions = ["system", "zh", "en"] as const;
const languageNames = { zh: "简体中文", en: "English" };
const motionOptions = ["system", "reduce", "full"] as const;
const motionLabels = {
  zh: { setting: "减弱动态效果", reduce: "开启", full: "关闭" },
  en: { setting: "Reduce motion", reduce: "On", full: "Off" },
};
const densityOptions = ["comfortable", "compact"] as const;
const densityLabels = {
  zh: { setting: "界面密度", comfortable: "舒适", compact: "紧凑" },
  en: { setting: "Interface density", comfortable: "Comfortable", compact: "Compact" },
};
const trayLabels = {
  zh: { setting: "后台运行", failed: "无法更新后台运行设置。" },
  en: { setting: "Run in background", failed: "Could not update the background running setting." },
};

type Props = {
  language: Language;
  languagePreference: LanguagePreference;
  onLanguageChange: (value: LanguagePreference) => void;
  motionPreference: MotionPreference;
  onMotionChange: (value: MotionPreference) => void;
  density: InterfaceDensity;
  onDensityChange: (value: InterfaceDensity) => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
};

export function AppearanceSettings({
  language, languagePreference, onLanguageChange,
  motionPreference, onMotionChange, density, onDensityChange, theme, onThemeChange,
}: Props) {
  const copy = labels[language];
  const motionCopy = motionLabels[language];
  const densityCopy = densityLabels[language];

  return (
    <div className="personal-settings">
      <SettingsCard>
        <SettingsRow label={<span id="appearance-theme-label" className="personal-field-label">{copy.theme}</span>}>
          <ThemeSelector
            labelId="appearance-theme-label"
            value={theme}
            labels={copy}
            onChange={onThemeChange}
          />
        </SettingsRow>
        <SettingsRow label={<span id="appearance-language-label" className="personal-field-label">{interfaceCopy[language].language}</span>}>
          <SettingsDropdown
            id="appearance-language"
            labelId="appearance-language-label"
            value={languagePreference}
            options={languageOptions}
            labelFor={(option) => option === "system" ? copy.system : languageNames[option]}
            onChange={onLanguageChange}
          />
        </SettingsRow>
        <SettingsRow label={<span id="appearance-motion-label" className="personal-field-label">{motionCopy.setting}</span>}>
          <SettingsDropdown
            id="appearance-motion"
            labelId="appearance-motion-label"
            value={motionPreference}
            options={motionOptions}
            labelFor={(option) => option === "system" ? copy.system : motionCopy[option]}
            onChange={onMotionChange}
          />
        </SettingsRow>
        <SettingsRow label={<span id="appearance-density-label" className="personal-field-label">{densityCopy.setting}</span>}>
          <SettingsDropdown
            id="appearance-density"
            labelId="appearance-density-label"
            value={density}
            options={densityOptions}
            labelFor={(option) => densityCopy[option]}
            onChange={onDensityChange}
          />
        </SettingsRow>
        {isTauri() && <AppTraySetting language={language} />}
      </SettingsCard>
    </div>
  );
}

function AppTraySetting({ language }: { language: Language }) {
  const copy = trayLabels[language];
  const [visible, setVisible] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void invoke<boolean>("tray_visibility").then(
      (value) => { if (active) setVisible(value); },
      (error) => {
        console.error(error);
        if (active) setFailed(true);
      },
    );
    return () => { active = false; };
  }, []);

  async function toggle() {
    if (visible === null || saving) return;
    const next = !visible;
    setSaving(true);
    setFailed(false);
    try {
      await invoke("set_tray_visibility", { visible: next });
      setVisible(next);
    } catch (error) {
      console.error(error);
      setFailed(true);
      const actual = await invoke<boolean>("tray_visibility").catch(() => visible);
      setVisible(actual);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsRow label={<div>
      <span className="personal-field-label">{copy.setting}</span>
      {failed && <p className="personal-hint" role="status">{copy.failed}</p>}
    </div>}>
      <Switch label={copy.setting} checked={visible ?? true} disabled={visible === null || saving}
        onToggle={() => void toggle()} />
    </SettingsRow>
  );
}
