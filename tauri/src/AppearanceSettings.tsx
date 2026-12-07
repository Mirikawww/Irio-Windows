import { interfaceCopy } from "./appearance";
import type { Language, LanguagePreference, ThemePreference } from "./appearance";
import { SettingsCard, SettingsDropdown, SettingsRow, ThemeSelector } from "./components";

export const appearanceSettingsTitle = { zh: "外观", en: "Appearance" };

const labels = {
  zh: { theme: "主题", system: "跟随系统", manual: "手动", light: "浅色", dark: "深色" },
  en: { theme: "Theme", system: "System", manual: "Manual", light: "Light", dark: "Dark" },
};
const languageOptions = ["system", "zh", "en"] as const;
const languageNames = { zh: "简体中文", en: "English" };

type Props = {
  language: Language;
  languagePreference: LanguagePreference;
  onLanguageChange: (value: LanguagePreference) => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
};

export function AppearanceSettings({ language, languagePreference, onLanguageChange, theme, onThemeChange }: Props) {
  const copy = labels[language];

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
      </SettingsCard>
    </div>
  );
}
