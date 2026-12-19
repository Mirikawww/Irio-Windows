import { Button } from "./Button";

type Props = {
  label: string;
  checked: boolean;
  disabled?: boolean;
  className?: string;
  onToggle: () => void;
};

export function Switch({ label, checked, disabled, className, onToggle }: Props) {
  return (
    <Button variant="icon" className={className ? `switch-button ${className}` : "switch-button"}
      role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={onToggle}>
      <span className="switch-track" aria-hidden="true" />
    </Button>
  );
}
