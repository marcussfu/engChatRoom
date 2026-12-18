import { useEffect, useRef, useState, type ReactNode } from "react";

/** Close an open popover when the user clicks outside `ref` or presses Escape. */
function useDismiss(ref: React.RefObject<HTMLElement>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, open, close]);
}

interface BarButtonProps {
  /** Shown as a tooltip above the button, and read out by screen readers. */
  tip: string;
  icon: ReactNode;
  /** Optional text next to the icon (most buttons are icon-only). */
  label?: string;
  active?: boolean;
  /** "Off" state for media toggles: drawn red, like a muted mic. */
  off?: boolean;
  disabled?: boolean;
  badge?: number;
  onClick?: () => void;
}

/** One button in the bottom bar. */
export function BarButton({ tip, icon, label, active, off, disabled, badge, onClick }: BarButtonProps) {
  const cls = ["bar__btn", label ? "bar__btn--label" : "", active ? "bar__btn--active" : "", off ? "bar__btn--off" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button className={cls} data-tip={tip} aria-label={tip} disabled={disabled} onClick={onClick}>
      {icon}
      {label && <span>{label}</span>}
      {badge !== undefined && badge > 0 && <span className="bar__badge">{badge}</span>}
    </button>
  );
}

interface BarMenuProps extends Omit<BarButtonProps, "onClick" | "active"> {
  /** The popover's content; `close` lets an item dismiss it after use. */
  children: (close: () => void) => ReactNode;
  /** Which edge of the button the popover lines up with. */
  align?: "left" | "right";
  /** Keep the content mounted while closed, so half-typed input survives. */
  keepMounted?: boolean;
  panelClassName?: string;
}

/** A bar button that opens a popover above itself. */
export function BarMenu({ children, align = "left", keepMounted, panelClassName, ...button }: BarMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(() => setOpen(false)).current;
  useDismiss(ref, open, close);

  return (
    <div className="bar__menu" ref={ref}>
      <BarButton {...button} active={open} onClick={() => setOpen((o) => !o)} />
      {(open || keepMounted) && (
        <div
          className={`bar__pop bar__pop--${align}${panelClassName ? ` ${panelClassName}` : ""}`}
          hidden={!open}
          role="menu"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
