import type { ReactNode } from "react";

export type ConfirmRow = { label: string; value: string };

type Props = {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  rows?: ConfirmRow[];
  /** Seconds left before the automatic rollback, or null while nothing is pending. */
  countdown?: number | null;
  primaryLabel: string;
  secondaryLabel: string;
  onPrimary: () => void;
  onSecondary: () => void;
  busy?: boolean;
};

/**
 * Modal used by every "apply, then confirm or roll back" flow.
 *
 * Display changes can leave the user with a black screen, so each one is
 * reversible for a few seconds; this is the shared UI for that window.
 */
export function ConfirmDialog({
  icon,
  title,
  description,
  rows,
  countdown,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
  busy = false,
}: Props) {
  return (
    <div className="mode-confirm-backdrop">
      <section
        className="mode-confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div className="mode-confirm-icon">{icon}</div>
        <h2 id="confirm-dialog-title">{title}</h2>
        <p>{description}</p>
        {rows && rows.length > 0 ? (
          <div className="mode-confirm-modes">
            {rows.map((row) => (
              <div key={row.label}>
                <span>{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>
        ) : null}
        {countdown !== null && countdown !== undefined ? (
          <div className="mode-confirm-countdown">
            若不确认，将在 <strong>{countdown}</strong> 秒后自动恢复。
          </div>
        ) : null}
        <div className="mode-confirm-actions">
          <button className="secondary-action" onClick={onSecondary} disabled={busy}>
            {secondaryLabel}
          </button>
          <button className="apply-button" onClick={onPrimary} disabled={busy}>
            {primaryLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
