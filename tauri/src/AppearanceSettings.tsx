import type { Language, ThemePreference } from "./appearance";
import { SettingsCard, SettingsRow, ThemeSelector } from "./components";

export const appearanceSettingsTitle = { zh: "外观", en: "Appearance" };

const labels = {
  zh: { theme: "主题", system: "跟随系统", manual: "手动", light: "浅色", dark: "深色" },
  en: { theme: "Theme", system: "System", manual: "Manual", light: "Light", dark: "Dark" },
};

type Props = {
  language: Language;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
};

export function AppearanceSettings({ language, theme, onThemeChange }: Props) {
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
      </SettingsCard>
    </div>
  );
}
