import type { ComponentPropsWithoutRef, ReactNode } from "react";

type Props = Omit<ComponentPropsWithoutRef<"button">, "children" | "type"> & {
  leading: ReactNode;
  children: ReactNode;
};

export function SettingsEntry({ leading, children, className, ...props }: Props) {
  return (
    <button {...props} type="button" className={className ? `settings-entry ${className}` : "settings-entry"}>
      {leading}
      <span>{children}</span>
    </button>
  );
}
