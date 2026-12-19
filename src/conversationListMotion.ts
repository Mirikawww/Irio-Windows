const timing = { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

// Capture visual positions before React changes the order, including any unfinished motion.
export function captureConversationList(list: HTMLElement | null) {
  if (!list || !list.closest('[data-motion="full"]')) return;
  const rows = () => Array.from(list.querySelectorAll<HTMLButtonElement>("button"));
  const before = new Map(rows().map((row) => [row, {
    top: row.getBoundingClientRect().top,
    title: row.textContent,
  }]));

  return () => {
    const current = rows();
    const bounds = list.getBoundingClientRect();
    for (const row of current) {
      for (const animation of row.getAnimations()) {
        if (animation.id === "conversation-move") animation.cancel();
      }
    }
    const positions = current.map((row) => ({ row, rect: row.getBoundingClientRect() }));
    for (const { row, rect } of positions) {
      if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue;
      const old = before.get(row);
      if (!old) {
        row.animate([{ opacity: 0, translate: "0 -10px" }, { opacity: 1, translate: "0 0" }],
          { ...timing, id: "conversation-move" });
        continue;
      }
      const offset = Math.max(-bounds.height, Math.min(bounds.height, old.top - rect.top));
      if (Math.abs(offset) >= 1) {
        row.animate([{ translate: "0 " + offset + "px" }, { translate: "0 0" }],
          { ...timing, id: "conversation-move" });
      }
      if (old.title !== row.textContent) {
        row.lastElementChild?.animate([{ opacity: 0, translate: "0 5px" }, { opacity: 1, translate: "0 0" }],
          { ...timing, duration: 200 });
      }
    }

    // The empty conversation is already gone. Only its non-interactive label fades out.
    for (const [row, old] of before) {
      if (row.isConnected || old.top < bounds.top || old.top >= bounds.bottom) continue;
      const label = document.createElement("div");
      label.className = "settings-entry conversation-exit";
      label.setAttribute("aria-hidden", "true");
      label.textContent = old.title;
      label.style.top = old.top - bounds.top + list.scrollTop + "px";
      list.append(label);
      const exit = label.animate([{ opacity: 1 }, { opacity: 0, translate: "0 -8px" }],
        { duration: 140, easing: "ease-out" });
      exit.finished.finally(() => label.remove()).catch(() => {});
    }
  };
}
