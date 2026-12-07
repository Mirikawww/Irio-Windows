import type { ComponentPropsWithoutRef, ReactNode } from "react";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children" | "type"> & {
  leading: ReactNode;
  children: ReactNode;
  labelTooltip?: string;
};

export function SettingsEntry({ leading, children, labelTooltip, className, ...props }: Props) {
  return (
    <button {...props} type="button" className={className ? `settings-entry ${className}` : "settings-entry"}
      data-tooltip={labelTooltip}>
      {leading}
      <span>{children}</span>
    </button>
  );
}
