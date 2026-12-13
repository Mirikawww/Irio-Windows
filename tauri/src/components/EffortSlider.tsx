import "./EffortSlider.css";

export const effortLevels = ["None", "Minimal", "Low", "Medium", "High", "XHigh", "Max"] as const;
export type Effort = typeof effortLevels[number];

export function EffortSlider({ label, value, onChange }: { label: string; value: Effort; onChange: (level: Effort) => void }) {
  const index = effortLevels.indexOf(value);
  const last = effortLevels.length - 1;
  return (
    <div className="effort-control">
      <div className="effort-caption"><span>{label}</span><span key={value}>{value}</span></div>
      <div className="effort-track">
        <div className="effort-marks" aria-hidden="true">
          {effortLevels.map((level) => <i key={level} />)}
        </div>
        <div className="effort-fill" style={{ width: `calc(18px + (100% - 18px) * ${index / last})` }} />
        <input type="range" min={0} max={last} step={1} value={index} aria-label={label} aria-valuetext={value}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          onChange={(event) => onChange(effortLevels[event.currentTarget.valueAsNumber])} />
      </div>
    </div>
  );
}
