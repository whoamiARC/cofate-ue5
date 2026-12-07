import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "./dialog.css";

export function AppDialog({
  title,
  label,
  detail,
  onClose,
  closeLabel = "关闭",
  locked = false,
  size = "default",
  actions,
  container,
  children,
}: {
  title: string;
  label?: string;
  detail?: string;
  onClose: () => void;
  closeLabel?: string;
  locked?: boolean;
  size?: "compact" | "default" | "wide";
  actions?: ReactNode;
  container?: HTMLElement | null;
  children: ReactNode;
}) {
  const native = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const detailId = useId();
  useEffect(() => {
    const dialog = native.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [container]);
  return createPortal(
    <dialog
      ref={native}
      className={"app-dialog app-dialog-" + size}
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
      aria-describedby={detail ? detailId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
    >
      <header className="app-dialog-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {detail && <p id={detailId}>{detail}</p>}
        </div>
        <button
          type="button"
          className="app-dialog-close"
          aria-label={closeLabel}
          onClick={onClose}
          disabled={locked}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="app-dialog-body">{children}</div>
      {actions && <footer className="app-dialog-actions">{actions}</footer>}
    </dialog>,
    container ?? document.body,
  );
}

export function ConfirmDialog({
  title,
  message,
  action,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  title: string;
  message: string;
  action: string;
  busy: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <AppDialog
      title={title}
      onClose={onClose}
      locked={busy}
      size="compact"
      actions={
        <>
          <button type="button" autoFocus disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={onConfirm}
          >
            {action}
          </button>
        </>
      }
    >
      <p>{message}</p>
      {error && <p role="alert">{error}</p>}
    </AppDialog>
  );
}
