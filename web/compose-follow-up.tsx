import { BellRing } from "lucide-react";
import { useState } from "react";
import { WorkspaceDialog } from "./workspace-dialog";

export function ComposeFollowUp({
  days,
  change,
  disabled,
}: {
  days: number;
  change: (days: number) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = days
    ? "Remind me if no reply in " + days + (days === 1 ? " day" : " days")
    : "Remind me if no reply";
  return (
    <>
      <button
        type="button"
        className="icon-button quiet compose-follow-up"
        aria-pressed={!!days}
        disabled={disabled}
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <BellRing size={17} />
      </button>
      {open && (
        <WorkspaceDialog title="Remind me if no reply" compact onClose={() => setOpen(false)}>
          <div className="follow-up-days">
            {[0, 1, 3, 7].map((n) => (
              <button
                type="button"
                className="quiet"
                key={n}
                aria-pressed={days === n}
                onClick={() => {
                  change(n);
                  setOpen(false);
                }}
              >
                {n ? (n === 1 ? "1 day after sending" : n + " days after sending") : "Off"}
              </button>
            ))}
          </div>
        </WorkspaceDialog>
      )}
    </>
  );
}
