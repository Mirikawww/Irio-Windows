import { CircleAlert, X } from "lucide-react";
import { Component, createRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Button } from "./Button";
import "./Alert.css";

// A kind identifies the card, while each trigger gets a fresh dismissal id.
type AlertAction = { label: string; onClick: () => void; disabled?: boolean };
type Notice = { kind: string; id: string; message: string; detail?: string; progress?: number | null; action?: AlertAction; persistent?: boolean };
type Props = {
  topLayer?: boolean;
  notices: Notice[];
  closeLabel: string;
  onDismiss: (id: string) => void;
};

const exitDuration = 160;
const revealInterval = 220;
const displayDuration = 5000;

export function Alert({ notices, closeLabel, onDismiss, topLayer = false }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const [previousNotices, setPreviousNotices] = useState(notices);
  const [displayed, setDisplayed] = useState<Notice[]>([]);
  const nextRevealAt = useRef(0);
  const visible = displayed.length > 0;

  // Keep modal alerts interactive while positioning them relative to the viewport.
  useLayoutEffect(() => {
    const element = layer.current;
    if (!topLayer || !visible || !element) return;
    element.showPopover();
    return () => {
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [topLayer, visible]);

  if (previousNotices !== notices) {
    setPreviousNotices(notices);
    setDisplayed((current) => {
      const repeated: Notice[] = [];
      const rest: Notice[] = [];
      for (const card of current) {
        const next = notices.find(({ kind }) => kind === card.kind);
        if (next && next.id !== card.id) repeated.push(next);
        else rest.push(next ?? card); // Retain dismissed cards through their exit animation.
      }
      return [...repeated, ...rest];
    });
  }

  useLayoutEffect(() => {
    const next = notices.find((notice) => !displayed.some(({ kind }) => kind === notice.kind));
    if (!next) return;

    const timer = window.setTimeout(() => {
      nextRevealAt.current = performance.now() + revealInterval;
      setDisplayed((current) => [next, ...current]);
    }, Math.max(0, nextRevealAt.current - performance.now()));
    return () => window.clearTimeout(timer);
  }, [notices, displayed]);

  const finishExit = useCallback((id: string) => {
    setDisplayed((current) => current.filter((card) => card.id !== id));
  }, []);

  return (
    <div ref={layer} popover={topLayer ? "manual" : undefined} className="snackbar-layer"
      style={{ "--snackbar-exit-duration": `${exitDuration}ms` } as CSSProperties}>
      <div className="snackbar-announcement" aria-live="polite" aria-relevant="additions text">
        {displayed.filter((card) => notices.some(({ id }) => id === card.id))
          .map(({ id, message, detail }) => <div key={id}>{detail ? message + " " + detail : message}</div>)}
      </div>
      {displayed.length > 0 && <AlertStack displayed={displayed} notices={notices}
        closeLabel={closeLabel} onDismiss={onDismiss} onExit={finishExit} />}
    </div>
  );
}

type StackProps = Props & {
  displayed: Notice[];
  onExit: (id: string) => void;
};

type StackState = { hovered: boolean; focused: boolean };

class AlertStack extends Component<StackProps, StackState> {
  state: StackState = { hovered: false, focused: false };
  private cards = createRef<HTMLDivElement>();
  private slotAnimations = new Map<Element, Animation>();

  getSnapshotBeforeUpdate(previousProps: StackProps, previousState: StackState) {
    const cards = this.cards.current;
    if (!cards) return null;

    const { displayed } = this.props;
    const { hovered, focused } = this.state;
    const layoutChanged = displayed.length !== previousProps.displayed.length || displayed.some((notice, index) => {
      const before = previousProps.displayed[index];
      return before?.kind !== notice.kind || before.message !== notice.message;
    });
    const expandedChanged = (hovered || focused) !== (previousState.hovered || previousState.focused);
    if (!layoutChanged && !expandedChanged) return null;

    // Read current positions before React moves the cards, including any animation in progress.
    return new Map(Array.from(cards.children, (slot) => [slot, slot.getBoundingClientRect()]));
  }

  componentDidUpdate(_previousProps: StackProps, _previousState: StackState, snapshot: Map<Element, DOMRect> | null) {
    const cards = this.cards.current;
    if (!cards) return;
    const fullMotion = cards.closest('[data-motion="full"]');
    if (!snapshot && fullMotion) return;

    this.cancelSlotAnimations();
    if (!snapshot || !fullMotion) return;

    const positions = Array.from(cards.children, (slot) => ({ slot, bounds: slot.getBoundingClientRect() }));
    for (const { slot, bounds } of positions) {
      const before = snapshot.get(slot);
      if (!before || !bounds.width || !bounds.height) continue;

      const x = before.left + before.width / 2 - (bounds.left + bounds.width / 2);
      const y = before.top + before.height / 2 - (bounds.top + bounds.height / 2);
      const scaleX = before.width / bounds.width;
      const scaleY = before.height / bounds.height;
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(scaleX - 1) < 0.01 && Math.abs(scaleY - 1) < 0.01) continue;

      const animation = slot.animate([
        { translate: `${x}px ${y}px`, scale: `${scaleX} ${scaleY}` },
        { translate: "0px 0px", scale: "1" },
      ], { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      this.slotAnimations.set(slot, animation);
    }
  }

  componentWillUnmount() {
    this.cancelSlotAnimations();
  }

  private cancelSlotAnimations() {
    for (const animation of this.slotAnimations.values()) animation.cancel();
    this.slotAnimations.clear();
  }

  render() {
    const { displayed, notices, closeLabel, onDismiss, onExit } = this.props;
    const expanded = this.state.hovered || this.state.focused;

    return (
      <div className="snackbar-stack" data-expanded={expanded || undefined}
        style={{ "--snackbar-peek-count": Math.min(displayed.length - 1, 2) } as CSSProperties}
        onPointerEnter={(event) => { if (event.pointerType !== "touch") this.setState({ hovered: true }); }}
        onPointerLeave={() => this.setState({ hovered: false })}
        onFocus={() => this.setState({ focused: true })}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) this.setState({ focused: false }); }}>
        <div ref={this.cards} className="snackbar-stack-cards">
          {displayed.map((notice, index) => (
            <div key={notice.kind} className="snackbar-slot" data-behind={index > 0 || undefined}
              data-hidden-in-stack={index > 2 || undefined}
              style={{
                "--snackbar-depth": Math.min(index, 2),
                zIndex: displayed.length - index,
              } as CSSProperties}>
              <AlertCard notice={notice} closeLabel={closeLabel} onDismiss={onDismiss} onExit={onExit}
                closing={!notices.some(({ id }) => id === notice.id)}
                counting={index === 0 && !expanded} covered={index > 0 && !expanded} />
            </div>
          ))}
        </div>
      </div>
    );
  }
}

function AlertCard({ notice, closing, counting, covered, closeLabel, onDismiss, onExit }: Omit<Props, "notices"> & {
  notice: Notice;
  closing: boolean;
  counting: boolean;
  covered: boolean;
  onExit: (id: string) => void;
}) {
  const { id, message, detail, progress, action, persistent } = notice;
  const remaining = useRef(displayDuration);
  const card = useRef<HTMLDivElement>(null);
  const previousId = useRef(id);

  useLayoutEffect(() => {
    if (previousId.current === id) return;
    previousId.current = id;
    const element = card.current;
    if (!element?.closest('[data-motion="full"]')) return;
    const shake = element.animate(
      [0, -5, 4, -3, 2, 0].map((x) => ({ translate: x + "px 0" })),
      { duration: 280, easing: "ease-out" },
    );
    return () => shake.cancel();
  }, [id]);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => onExit(id), exitDuration);
    return () => window.clearTimeout(timer);
  }, [closing, id, onExit]);

  useLayoutEffect(() => {
    remaining.current = displayDuration;
  }, [id, message]);

  useLayoutEffect(() => {
    if (closing || !counting || persistent) return;
    const started = performance.now();
    const timer = window.setTimeout(() => onDismiss(id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [closing, counting, id, message, onDismiss, persistent]);

  return (
    <div ref={card} className="snackbar-card" data-closing={closing || undefined} data-has-action={action ? true : undefined}
      data-has-progress={progress !== undefined ? true : undefined} inert={closing || covered}>
      <CircleAlert size={18} className="snackbar-icon" aria-hidden="true" />
      <div className="snackbar-copy" aria-hidden="true">
        <span className="snackbar-message">{message}</span>
        {detail && <span className="snackbar-detail">{detail}</span>}
      </div>
      {action && <button type="button" className="snackbar-action" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}
      <Button variant="icon" className="snackbar-close" aria-label={closeLabel} onClick={() => onDismiss(id)}>
        <X size={16} aria-hidden="true" />
      </Button>
      {progress !== undefined && (
        <div className="snackbar-progress" role="progressbar" aria-label={message}
          aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={progress === null ? undefined : Math.round(Math.min(100, Math.max(0, progress)))}>
          <span className="snackbar-progress-fill" data-indeterminate={progress === null || undefined}
            style={progress === null ? undefined : { transform: "scaleX(" + Math.min(100, Math.max(0, progress)) / 100 + ")" }} />
        </div>
      )}
    </div>
  );
}
