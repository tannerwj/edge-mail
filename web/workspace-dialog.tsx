import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function WorkspaceDialog({
  title,
  onClose,
  children,
  compact = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={compact ? "workspace-dialog compact-dialog" : "workspace-dialog"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="workspace-dialog-surface">
        <header>
          <h1>{title}</h1>
          <div className="workspace-dialog-actions">
            <button
              type="button"
              className="icon-button"
              aria-label={"Close " + title.toLowerCase()}
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </header>
        {children}
      </div>
    </dialog>
  );
}
