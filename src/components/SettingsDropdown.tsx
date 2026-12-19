import { Check, ChevronsUpDown } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { CSSProperties } from "react";
import "./SettingsDropdown.css";

type Props<T extends string> = {
  id: string;
  labelId: string;
  value: T;
  options: readonly T[];
  labelFor: (value: T) => string;
  onChange: (value: T) => void;
  className?: string;
  disabled?: boolean;
  busy?: boolean;
};

export function SettingsDropdown<T extends string>({ id, labelId, value, options, labelFor, onChange, className = "", disabled, busy }: Props<T>) {
  const menuId = useId();
  const anchor = `--settings-dropdown-${id}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const [menuExit, setMenuExit] = useState<{ selected: T; hovered: number; focused: number } | null>(null);
  const menuValue = menuExit?.selected ?? value;
  return (
    <>
      <button
        ref={trigger}
        id={id}
        style={{ anchorName: anchor } as CSSProperties}
        className={`settings-dropdown-trigger ${className}`}
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-labelledby={`${labelId} ${id}-value`}
        disabled={disabled}
        aria-disabled={busy || undefined}
        onClick={(event) => { if (busy) event.preventDefault(); }}
      >
        <span id={`${id}-value`}>{labelFor(value)}</span>
        <ChevronsUpDown size={12} aria-hidden="true" />
      </button>
      <div
        id={menuId}
        className="settings-dropdown-menu"
        popover="auto"
        style={{ positionAnchor: anchor, "--selected-option-index": options.indexOf(menuValue), "--dropdown-option-count": options.length } as CSSProperties}
        role="menu"
        aria-labelledby={labelId}
        onBeforeToggle={(event) => {
          const menu = event.currentTarget;
          if (event.newState === "open") {
            setMenuExit(null);
            menu.style.removeProperty("--dropdown-menu-exit-top");
            menu.style.removeProperty("--dropdown-menu-exit-left");
            menu.style.removeProperty("--dropdown-menu-exit-width");
          } else {
            // Keep the visible state stable until the close transition ends.
            const options = Array.from(menu.querySelectorAll("button"));
            setMenuExit({
              selected: value,
              hovered: options.findIndex((option) => option.matches(":hover")),
              focused: options.findIndex((option) => option.matches(":focus-visible")),
            });
            const { top, left, width } = menu.getBoundingClientRect();
            menu.style.setProperty("--dropdown-menu-exit-top", `${top}px`);
            menu.style.setProperty("--dropdown-menu-exit-left", `${left}px`);
            menu.style.setProperty("--dropdown-menu-exit-width", `${width}px`);
          }
        }}
        onToggle={(event) => {
          if (event.newState === "open") {
            event.currentTarget.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
          }
        }}
        onKeyDown={(event) => {
          const key = event.key;
          if (key === "Escape") {
            event.preventDefault();
            event.currentTarget.hidePopover();
            trigger.current?.focus();
            return;
          }
          if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
          event.preventDefault();
          const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
          const index = options.findIndex((option) => option === document.activeElement);
          const next = key === "Home" ? 0 : key === "End" ? options.length - 1
            : (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
          options[next]?.focus();
        }}
      >
        {options.map((option, index) => (
          <button
            key={option}
            type="button"
            role="menuitemradio"
            aria-checked={option === menuValue}
            data-exit-hover={menuExit?.hovered === index || undefined}
            data-exit-focus={menuExit?.focused === index || undefined}
            tabIndex={-1}
            onClick={(event) => {
              if (busy) return;
              event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
              trigger.current?.focus();
              if (option !== value) onChange(option);
            }}
          >
            <span aria-hidden="true">
              {option === menuValue && <Check size={14} />}
            </span>
            <span>{labelFor(option)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
