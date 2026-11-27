import { ChevronUp, Moon, Settings, UserRound } from "lucide-react";
import { useRef } from "react";
import type { Ref } from "react";
import { interfaceCopy } from "./appearance";
import type { Language } from "./appearance";

type Props = {
  triggerRef: Ref<HTMLButtonElement>;
  avatar: string | null;
  name: string;
  version: string;
  language: Language;
  dark: boolean;
  onAvatarError: () => void;
  onToggleDark: () => void;
  onSettings: () => void;
};

export function ProfileMenu({ triggerRef, avatar, name, version, language, dark, onAvatarError, onToggleDark, onSettings }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const copy = interfaceCopy[language];
  const avatarView = () => (
    <span className="sidebar-avatar" aria-hidden="true">
      {avatar ? <img src={avatar} alt="" onError={onAvatarError} /> : <UserRound size={16} />}
    </span>
  );

  return (
    <div className="sidebar-profile">
      <button ref={triggerRef} type="button" className="profile-trigger" popoverTarget="profile-menu" aria-label={`${copy.profile}: ${name}`}>
        {avatarView()}
        <span className="sidebar-profile-name" title={name}>{name}</span>
        <ChevronUp className="profile-chevron" size={15} aria-hidden="true" />
      </button>
      <div ref={menu} id="profile-menu" popover="auto" className="profile-menu">
        <div className="profile-menu-heading">
          {avatarView()}
          <span className="sidebar-profile-name" title={name}>{name}</span>
        </div>
        <button type="button" className="profile-menu-row" role="switch" aria-checked={dark} onClick={onToggleDark}>
          <Moon size={16} aria-hidden="true" />
          <span>{copy.dark}</span>
          <span className="profile-switch" aria-hidden="true" />
        </button>
        <button type="button" className="profile-menu-row" onClick={() => { menu.current?.hidePopover(); onSettings(); }}>
          <Settings size={16} aria-hidden="true" />
          <span>{copy.settings}</span>
        </button>
        <div className="profile-version">{copy.version} {version}</div>
      </div>
    </div>
  );
}
