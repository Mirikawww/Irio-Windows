import { UserRound } from "lucide-react";
import type { CSSProperties } from "react";
import "./UserAvatar.css";

type Props = {
  src: string | null;
  size?: number;
  onImageError: () => void;
} & (
  | { onClick?: never; label?: never; disabled?: never }
  | { onClick: () => void; label: string; disabled?: boolean }
);

export function UserAvatar({ src, size = 28, onImageError, onClick, label, disabled }: Props) {
  const style = { "--user-avatar-size": `${size}px` } as CSSProperties;
  const face = src ? <img src={src} alt="" onError={onImageError} /> : <UserRound aria-hidden="true" />;

  if (onClick) {
    return (
      <button type="button" className="user-avatar" style={style} aria-label={label} data-tooltip={label}
        disabled={disabled} onClick={onClick}>
        {face}
      </button>
    );
  }

  return <span className="user-avatar" style={style} aria-hidden="true">{face}</span>;
}
