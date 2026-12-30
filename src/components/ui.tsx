import { IconButton } from "./controls";
import { Icon } from "./Icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, FileAudio, MessageSquareText } from "lucide-react";
import { useUiLanguage } from "../ui-language";
import { translateMessage } from "../ui-messages";
import { VisitorCreditMessage } from "../pomelo/VisitorCreditMessage";
export function Modal({
  title,
  onClose,
  children,
  className,
}: {
  className?: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const restoreFrame = useRef<number | null>(null);
  const language = useUiLanguage();
  const [error, setError] = useState("");
  useEffect(() => {
    const listener = (event: Event) =>
      setError((event as CustomEvent<string>).detail);
    addEventListener("memo-operation-error", listener);
    return () => removeEventListener("memo-operation-error", listener);
  }, []);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (restoreFrame.current !== null) cancelAnimationFrame(restoreFrame.current);
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active !== document.documentElement && !d.contains(active)) {
      opener.current = active;
    }
    d.showModal();
    d.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      d.close();
      // Wait for removal and caller-owned focus effects; StrictMode replay cancels this frame.
      restoreFrame.current = requestAnimationFrame(() => {
        restoreFrame.current = null;
        const target = opener.current;
        const focused = document.activeElement;
        if (d.isConnected || !target?.isConnected || target.closest("[inert]")) return;
        if (focused && focused !== document.body && focused !== document.documentElement && focused.isConnected) return;
        if (Array.from(document.querySelectorAll("dialog[open]")).some(dialog => !dialog.contains(target))) return;
        target.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <dialog ref={ref} className={className} aria-label={title} onCancel={event => {
      // The owner may keep a busy editor open to preserve its draft.
      event.preventDefault();
      onClose();
    }}>
      <header className="modal-head">
        <h2>{title}</h2>
        <IconButton
          className="icon-button"
          onClick={onClose}
          label={language === "zh-CN" ? "关闭对话框" : "Close dialog"}
        >
          <Icon glyph={X} size="transport" />
        </IconButton>
      </header>
      {error && (
        <div className="notice danger modal-error" role="alert">
          <VisitorCreditMessage message={translateMessage(error, language)} language={language} />
        </div>
      )}
      {children}
    </dialog>
  );
}
export function Brand({ small = false }: { small?: boolean }) {
  const language = useUiLanguage();
  return (
    <div className={`brand ${small ? "brand-small" : ""}`}>
      <span className="brand-mark">
        <Icon glyph={MessageSquareText} size="heading" />
      </span>
      <span>
        Meeting<span className="brand-light">Memo</span>
        {!small && <small>{language === "zh-CN" ? "您的会议工作空间" : "YOUR MEETING WORKSPACE"}</small>}
      </span>
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="empty">
      <div className="empty-symbol">
        <Icon glyph={FileAudio} size="empty" strokeWidth={1.5} />
      </div>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export type PillTone = "neutral" | "green" | "sand" | "danger" | "light";
export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: PillTone;
}) {
  return <span className={`pill ${tone}`}>{children}</span>;
}
