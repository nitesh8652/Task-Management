import { CircleAlert, LoaderCircle, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';

const BUTTON = {
  primary: 'bg-brand text-white hover:bg-brand-hover',
  quiet: 'border border-line bg-surface text-ink hover:bg-tint',
  danger: 'bg-danger-fill text-white hover:brightness-90',
};

export function Button({ variant = 'primary', icon: Icon, busy, className = '', children, ...props }) {
  return (
    <button
      type="button"
      disabled={busy}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${BUTTON[variant]} ${className}`}
      {...props}
    >
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = '', ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-9 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-tint hover:text-brand-ink ${className}`}
      {...props}
    >
      <Icon className="size-4.5" aria-hidden />
    </button>
  );
}

/** Opens a delete confirmation. `label` says what is deleted. */
export function DeleteButton({ label, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-tint"
      {...props}
    >
      <Trash2 className="size-4" aria-hidden />Delete
    </button>
  );
}

export const inputClass =
  'w-full rounded-md border border-line bg-surface px-3 py-2.5 text-base sm:text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/25';

/** Labelled input. Pass `as` to render a textarea or select. */
export function Field({ label, hint, as: Control = 'input', className = '', ...props }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <Control id={id} className={inputClass} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">{hint}</p>}
    </div>
  );
}

export function ErrorMessage({ children, onRetry }) {
  if (!children) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md bg-danger-tint px-3 py-2.5 text-sm text-danger">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">{children}</p>
      {onRetry && <button type="button" onClick={onRetry} className="font-semibold underline">Try again</button>}
    </div>
  );
}

export function Loading() {
  return (
    <div role="status" className="grid place-items-center py-20 text-brand-ink">
      <LoaderCircle className="size-6 animate-spin" aria-hidden />
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-line px-6 py-16 text-center">
      <Icon className="size-7 text-brand-ink" strokeWidth={1.6} aria-hidden />
      <p className="mt-3 font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
    </div>
  );
}

export function PageHeader({ title, children }) {
  return (
    <div className="mb-6 flex min-h-10 flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
      {children}
    </div>
  );
}

/** Native modal dialog: focus trap, Esc and focus return come from the browser. */
export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    // The browser would focus the close button; start in the form's first field instead.
    dialog.querySelector('form :is(input, textarea, select)')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-line bg-surface p-6 text-ink shadow-xl"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 id={titleId} className="text-lg font-bold">{title}</h2>
        <IconButton icon={X} label="Close" onClick={onClose} className="-mr-2" />
      </div>
      {children}
    </dialog>
  );
}

export function ModalActions({ children }) {
  return <div className="flex justify-end gap-2 pt-1">{children}</div>;
}
