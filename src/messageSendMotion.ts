// Capture the draft before the editor clears it. All coordinates are viewport pixels.
export function captureDraft(composer: HTMLElement, list: HTMLElement) {
  const editor = composer.querySelector(".composer-editable");
  return {
    frame: composer.getBoundingClientRect(),
    content: composer.querySelector(".draft-attachments > li")?.getBoundingClientRect()
      ?? editor?.firstElementChild?.getBoundingClientRect() ?? editor?.getBoundingClientRect(),
    previousTop: list.lastElementChild?.getBoundingClientRect().top,
  };
}

export function messageFlightDuration(hasPreviousMessage: boolean) {
  return hasPreviousMessage ? 420 : 480;
}

export function shouldAnimateMessageEntry(distanceToBottom: number) {
  return distanceToBottom < 40;
}

export function flyMessage(source: ReturnType<typeof captureDraft>, composer: HTMLElement, list: HTMLElement, signal: AbortSignal) {
  const row = Array.from(list.children).reverse().find((element) => element.classList.contains("user-message"));
  const bubble = row?.querySelector<HTMLElement>(".user-bubble");
  if (!row || !bubble) return;

  // Use the final layout from the first frame. The first attachment or text line
  // anchors the whole bubble without resizing or reflowing its contents.
  const target = bubble.querySelector(".chat-attachments > li, .message-markdown")?.getBoundingClientRect();
  const frame = bubble.getBoundingClientRect();
  const viewport = list.getBoundingClientRect();
  const composerTop = composer.getBoundingClientRect().top;
  const previous = row.previousElementSibling;
  const shift = previous && source.previousTop !== undefined
    ? source.previousTop - previous.getBoundingClientRect().top : 0;
  const timing: KeyframeAnimationOptions = {
    duration: messageFlightDuration(Boolean(previous)), easing: "cubic-bezier(0.22, 0.78, 0.18, 1)", composite: "add",
  };
  const animations: Animation[] = [];
  const move = (element: Element, x: number, y: number) => {
    if (Math.abs(x) + Math.abs(y) < 0.5) return;
    animations.push(element.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], timing));
  };

  // Scroll is already at its final position. Only move history that crosses the viewport.
  if (Math.abs(shift) >= 0.5) {
    const top = viewport.top;
    const distance = Math.min(shift, list.clientHeight);
    for (let item = previous; item; item = item.previousElementSibling) {
      if (item.getBoundingClientRect().bottom + Math.max(0, distance) < top) break;
      // A transformed row would become the containing block of its fixed flying bubble.
      // Move its children instead, adding each scroll delta to any unfinished flight.
      if (item.classList.contains("user-message")) {
        const older = item.querySelector<HTMLElement>(".user-bubble");
        if (older && item.classList.contains("is-sending")) {
          older.style.top = parseFloat(older.style.top) - shift + "px";
        }
        for (const child of item.children) move(child, 0, distance);
      } else {
        move(item, 0, distance);
      }
    }
  }
  move(composer, 0, source.frame.top - composerTop);

  const x = target && source.content ? source.content.left - target.left : source.frame.left - frame.left;
  const y = target && source.content ? source.content.top - target.top : source.frame.top - frame.top;
  // Only the flying bubble crosses the scroll boundary at the top of the composer.
  const startX = Math.max(viewport.left, Math.min(frame.left + x, viewport.right - frame.width));
  const startY = Math.min(frame.top + y, source.frame.bottom - frame.height);
  // Reserve the final slot while the real bubble flies outside the scroll clip.
  const slot = document.createElement("div");
  slot.style.width = frame.width + "px";
  slot.style.height = frame.height + "px";
  bubble.before(slot);
  Object.assign(bubble.style, {
    left: frame.left + "px", top: frame.top + "px", width: frame.width + "px",
  });
  row.classList.add("is-sending");
  move(bubble, startX - frame.left, startY - frame.top);
  const cleanup = () => {
    signal.removeEventListener("abort", cleanup);
    slot.remove();
    bubble.style.left = bubble.style.top = bubble.style.width = "";
    row.classList.remove("is-sending");
    for (const animation of animations) animation.cancel();
  };
  signal.addEventListener("abort", cleanup, { once: true });
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (!signal.aborted) cleanup();
  });
}
