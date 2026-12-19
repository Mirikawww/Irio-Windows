import { useId } from "react";
import type { ThemePreference } from "../appearance";
import "./ThemeSelector.css";

const options = ["system", "light", "dark"] as const;

type Props = {
  labelId: string;
  labels: Record<ThemePreference | "manual", string>;
  value: ThemePreference;
  onChange: (value: ThemePreference) => void;
};

export function ThemeSelector({ labelId, labels, value, onChange }: Props) {
  const name = useId();

  return (
    <fieldset className="theme-selector" aria-labelledby={labelId} data-theme={value}>
      <div className="theme-selector-track">
        <div className="theme-selector-options">
          <span className="theme-selector-manual" aria-hidden="true">{labels.manual}</span>
          <span className="theme-selector-separator" aria-hidden="true">/</span>
          {options.map((option) => (
            <label key={option} className="theme-selector-option">
              <input type="radio" name={name} value={option} checked={option === value}
                onChange={() => onChange(option)} />
              <span>{labels[option]}</span>
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
