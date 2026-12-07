import type { ComponentPropsWithoutRef, ReactNode } from "react";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children" | "type"> & {
  leading: ReactNode;
  children: ReactNode;
  labelTitle?: string;
};

export function SettingsEntry({ leading, children, labelTitle, className, ...props }: Props) {
  return (
    <button {...props} type="button" className={className ? `settings-entry ${className}` : "settings-entry"}>
      {leading}
      <span title={labelTitle}>{children}</span>
    </button>
  );
}
