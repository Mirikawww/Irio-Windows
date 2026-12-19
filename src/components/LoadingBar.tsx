import "./LoadingBar.css";

export function LoadingBar({ active = true }: { active?: boolean }) {
  return (
    <span className="loading-bar" data-active={active} aria-hidden="true">
      <span />
    </span>
  );
}
