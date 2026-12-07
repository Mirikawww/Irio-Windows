import type { ComponentPropsWithRef } from "react";

type Props = ComponentPropsWithRef<"button"> & { variant?: "settings" | "icon" };

export function Button({ variant = "settings", className, type = "button", ...props }: Props) {
  const baseClass = variant === "icon" ? "icon-button" : "personal-button";
  return <button {...props} type={type} className={className ? `${baseClass} ${className}` : baseClass} />;
}
