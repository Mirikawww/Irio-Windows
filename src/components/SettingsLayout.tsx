import type { ComponentPropsWithoutRef, ReactNode } from "react";

type CardProps =
  | ({ as?: "div" } & ComponentPropsWithoutRef<"div">)
  | ({ as: "fieldset" } & ComponentPropsWithoutRef<"fieldset">);

export function SettingsCard(props: CardProps) {
  const className = props.className ? `personal-card ${props.className}` : "personal-card";
  if (props.as === "fieldset") {
    const { as, ...fieldsetProps } = props;
    return <fieldset {...fieldsetProps} className={className} />;
  }

  const { as, ...divProps } = props;
  return <div {...divProps} className={className} />;
}

export function SettingsRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="personal-row">
      {label}
      <div className="personal-actions">{children}</div>
    </div>
  );
}
