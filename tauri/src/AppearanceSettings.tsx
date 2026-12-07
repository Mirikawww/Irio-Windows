import { interfaceCopy } from "./appearance";
import type { Language, LanguagePreference, MotionPreference, ThemePreference } from "./appearance";
import { SettingsCard, SettingsDropdown, SettingsRow, ThemeSelector } from "./components";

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

type Props = {
  language: Language;
  languagePreference: LanguagePreference;
  onLanguageChange: (value: LanguagePreference) => void;
  motionPreference: MotionPreference;
  onMotionChange: (value: MotionPreference) => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
};

export function AppearanceSettings({
  language, languagePreference, onLanguageChange,
  motionPreference, onMotionChange, theme, onThemeChange,
}: Props) {
  const copy = labels[language];
  const motionCopy = motionLabels[language];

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
      </SettingsCard>
    </div>
  );
}
