import { useEffect, useRef } from "react";
import "./TooltipLayer.css";

const triggerSelector = "[data-tooltip]";
const hoverDelay = 500;
const leaveDelay = 150;
const inset = 8;
const gap = 6;

function findTrigger(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>(triggerSelector) : null;
}

function updateTooltip(bubble: HTMLDivElement, trigger: HTMLElement) {
  const label = document.createElement("span");
  label.textContent = trigger.dataset.tooltip ?? "";
  bubble.replaceChildren(label);

  const shortcut = trigger.dataset.tooltipShortcut;
  if (!shortcut) return;

  const keys = document.createElement("span");
  keys.className = "tooltip-shortcut";
  for (const key of shortcut.split("+")) {
    const keycap = document.createElement("kbd");
    keycap.className = "tooltip-keycap";
    keycap.textContent = key;
    keys.append(keycap);
  }
  bubble.append(keys);
}

export function TooltipLayer() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    const host: HTMLDivElement = hostRef.current;

    const bubble = document.createElement("div");
    bubble.className = "tooltip-bubble";
    bubble.setAttribute("popover", "manual");
    // Each trigger already exposes its label or status to assistive technology.
    bubble.setAttribute("aria-hidden", "true");

    let trigger: HTMLElement | null = null;
    let openTimer: number | undefined;
    let closeTimer: number | undefined;
    let visible = false;

    function dismiss() {
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      observer.disconnect();
      textObserver.disconnect();
      if (visible) bubble.hidePopover();
      bubble.remove();
      visible = false;
      trigger = null;
    }

    function position() {
      if (!trigger?.isConnected || !trigger.dataset.tooltip || trigger.getClientRects().length === 0) {
        dismiss();
        return;
      }

      const bounds = trigger.getBoundingClientRect();
      const width = bubble.offsetWidth;
      const height = bubble.offsetHeight;
      const { clientWidth, clientHeight } = document.documentElement;
      const right = trigger.dataset.tooltipSide === "right";
      bubble.toggleAttribute("data-anchor-right", right);
      if (right && CSS.supports("left", "anchor(right)")) {
        bubble.style.removeProperty("left");
        bubble.style.removeProperty("top");
        return;
      }
      const above = bounds.top - height - gap;
      const x = right ? bounds.right + gap : bounds.left + (bounds.width - width) / 2;
      const y = right ? bounds.top + (bounds.height - height) / 2
        : above < inset ? bounds.bottom + gap : above;
      bubble.style.left = `${Math.max(inset, Math.min(x, clientWidth - width - inset))}px`;
      bubble.style.top = `${Math.max(inset, Math.min(y, clientHeight - height - inset))}px`;
    }

    const observer = new ResizeObserver(position);
    const textObserver = new MutationObserver(() => {
      if (!trigger) return;
      updateTooltip(bubble, trigger);
      position();
    });

    function open(instant = false) {
      if (!trigger?.isConnected || !trigger.dataset.tooltip || trigger.getClientRects().length === 0) {
        dismiss();
        return;
      }

      const parent = trigger.closest("dialog[open]") ?? host;
      bubble.toggleAttribute("data-instant", instant);
      updateTooltip(bubble, trigger);
      if (bubble.parentElement !== parent) parent.append(bubble);
      if (!visible || !bubble.matches(":popover-open")) bubble.showPopover();
      visible = true;
      position();
      if (visible) {
        observer.observe(trigger);
        observer.observe(bubble);
        textObserver.observe(trigger, {
          attributes: true, attributeFilter: ["data-tooltip", "data-tooltip-shortcut", "data-tooltip-side"],
        });
      }
    }

    function show(next: HTMLElement, delay: number) {
      if (next === trigger) {
        window.clearTimeout(closeTimer);
        if (!visible && delay === 0) {
          window.clearTimeout(openTimer);
          open();
        }
        return;
      }

      // Keep the open popover through short gaps between adjacent controls.
      if (visible) {
        window.clearTimeout(closeTimer);
        observer.disconnect();
        textObserver.disconnect();
        trigger = next;
        open(true);
        return;
      }
      dismiss();
      trigger = next;
      if (delay === 0) open();
      else openTimer = window.setTimeout(open, delay);
    }

    function onPointerOver(event: PointerEvent) {
      if (event.pointerType === "touch" || event.buttons !== 0) return;
      if (event.target instanceof Node && bubble.contains(event.target)) {
        window.clearTimeout(closeTimer);
        return;
      }
      const next = findTrigger(event.target);
      if (next) show(next, hoverDelay);
    }

    function onPointerOut(event: PointerEvent) {
      if (!(event.target instanceof Node && bubble.contains(event.target)) && findTrigger(event.target) !== trigger) return;
      if (!trigger || findTrigger(event.relatedTarget) === trigger) return;
      if (event.relatedTarget instanceof Node && bubble.contains(event.relatedTarget)) return;
      if (trigger === document.activeElement && trigger.matches(":focus-visible")) return;
      if (!visible) dismiss();
      else closeTimer = window.setTimeout(dismiss, leaveDelay);
    }

    function onFocusIn(event: FocusEvent) {
      const next = findTrigger(event.target);
      if (next?.matches(":focus-visible")) show(next, 0);
    }

    function onFocusOut(event: FocusEvent) {
      if (trigger && findTrigger(event.target) === trigger) dismiss();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") dismiss();
    }

    function onBeforeToggle(event: ToggleEvent) {
      if (event.target !== bubble && event.newState === "open") dismiss();
    }

    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    document.addEventListener("pointerover", onPointerOver, options);
    document.addEventListener("pointerout", onPointerOut, options);
    document.addEventListener("pointerdown", dismiss, options);
    document.addEventListener("focusin", onFocusIn, options);
    document.addEventListener("focusout", onFocusOut, options);
    document.addEventListener("keydown", onKeyDown, options);
    document.addEventListener("beforetoggle", onBeforeToggle, options);
    document.addEventListener("scroll", dismiss, options);
    window.addEventListener("resize", dismiss, options);
    window.addEventListener("blur", dismiss, options);

    return () => {
      listeners.abort();
      dismiss();
    };
  }, []);

  return <div ref={hostRef} className="tooltip-host" />;
}
