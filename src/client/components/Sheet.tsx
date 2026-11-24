import { type ReactNode, useEffect, useRef } from 'react';

/** A parchment panel over the game. Native dialog, so focus and Escape behave. */
export function Sheet({ label, onClose, children, className }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Start on the text, not with a focus ring on the close button.
    body.current?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`sheet ${className ?? ''}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body" ref={body} tabIndex={-1}>
        <button type="button" className="sheet-close" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M4 4l12 12M16 4L4 16" />
          </svg>
        </button>
        {children}
      </div>
    </dialog>
  );
}
