import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { Box } from "./api";
import { TimePresets } from "./time-presets";
import { WorkspaceDialog } from "./workspace-dialog";

export function SendControls({
  box,
  delay,
  setDelay,
  disabled,
  send,
  sendNowOnly,
}: {
  box: Box;
  delay: number;
  setDelay: (value: number) => void;
  disabled: boolean;
  sendNowOnly?: boolean;
  send: (scheduledFor?: number) => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState("");
  const [openedAt, setOpenedAt] = useState(0);
  if (!box.send_from) return null;
  const timestamp = new Date(time).getTime();
  const tooSoon = !!time && timestamp < openedAt + delay * 1000;
  return (
    <div className={"compose-actions" + (sendNowOnly ? "" : " send-split")}>
      <button
        type="button"
        disabled={disabled}
        title={box.capture ? "Send to capture" : "Send (⌘ or Ctrl + Enter)"}
        aria-label={box.capture ? "Send to capture" : "Send"}
        aria-keyshortcuts="Meta+Enter Control+Enter"
        onClick={() => void send()}
      >
        Send
      </button>
      {!sendNowOnly && (
        <button
          type="button"
          className="send-later"
          aria-label="Send later"
          title="Send later"
          aria-haspopup="dialog"
          onClick={() => {
            setOpenedAt(Date.now());
            setOpen(true);
          }}
        >
          <ChevronDown size={16} />
        </button>
      )}
      {open && (
        <WorkspaceDialog title="Send later" onClose={() => setOpen(false)} compact>
          <form
            className="schedule-picker"
            onSubmit={(event) => {
              event.preventDefault();
              if (timestamp < Date.now() + delay * 1000) {
                setOpenedAt(Date.now());
                return;
              }
              setOpen(false);
              void send(timestamp);
            }}
          >
            <TimePresets choose={setTime} selected={time} />
            <label>
              Send at (local time)
              <input
                type="datetime-local"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
            {tooSoon && <small role="alert">Choose a future time.</small>}
            <div className="schedule-actions">
              <label>
                Undo window
                <select value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
                  {[5, 10, 20, 30].map((n) => (
                    <option key={n} value={n}>
                      {n} seconds
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={disabled || !time || tooSoon}>Schedule send</button>
            </div>
          </form>
        </WorkspaceDialog>
      )}
    </div>
  );
}
