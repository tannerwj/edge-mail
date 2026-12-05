import { ComposeFollowUp } from "./compose-follow-up";
import { Paperclip, Trash2, Type } from "lucide-react";
import { ComposerLibrary } from "./composer-library";
import { SendControls } from "./send-controls";
import type { Box } from "./api";
import type { useDraftAutosave } from "./draft-state";

type Editor = ReturnType<typeof useDraftAutosave>;
type Props = Pick<Editor, "content" | "status" | "edit" | "update"> & {
  box: Box;
  formatting: boolean;
  setFormatting: (value: boolean) => void;
  uploading: boolean;
  submitting: boolean;
  canSend: boolean;
  send: (at?: number) => Promise<void>;
  days: number;
  changeDays: (days: number) => void;
  delay: number;
  setDelay: (seconds: number) => void;
  discard: () => Promise<void>;
  attach: () => void;
};
const split = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export function ComposeToolbar({
  box,
  content,
  status,
  edit,
  update,
  formatting,
  setFormatting,
  uploading,
  submitting,
  canSend,
  send,
  days,
  changeDays,
  delay,
  setDelay,
  discard,
  attach,
}: Props) {
  const busy = uploading || submitting;
  const routine = ["Saved", "Saving…", "Unsaved changes"].includes(status);
  return (
    <>
      <footer className="compose-footer">
        <SendControls
          box={box}
          delay={delay}
          setDelay={setDelay}
          disabled={!canSend}
          send={send}
          sendNowOnly={!!content.protectedId}
        />
        {box.send_from && <ComposeFollowUp days={days} change={changeDays} disabled={busy} />}
        {!content.pgp && !content.protectedId && (
          <div className="compose-tools">
            <button
              type="button"
              className="icon-button quiet"
              aria-label="Formatting"
              title="Formatting"
              aria-pressed={formatting}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setFormatting(!formatting)}
            >
              <Type size={17} />
            </button>
            <button
              type="button"
              className="icon-button quiet"
              aria-label="Attach files"
              title="Attach files"
              disabled={busy}
              onClick={attach}
            >
              <Paperclip size={17} />
            </button>
            <ComposerLibrary
              {...{
                box: box.id,
                content: {
                  subject: content.subject,
                  body: content.body,
                  rich: content.rich,
                  format: content.format,
                },
              }}
              apply={(t) =>
                update({
                  subject: t.subject,
                  rich: !!t.rich,
                  body: t.body,
                  format: t.format ?? undefined,
                })
              }
              add={(addresses, field = "to") => {
                const next = [...new Set([...split(content[field]), ...addresses])].join(", ");
                const recipients = new Set(
                  (["to", "cc", "bcc"] as const)
                    .flatMap((name) => split(name === field ? next : content[name]))
                    .map((value) => value.toLowerCase()),
                );
                if (next.length > 4096 || recipients.size > 50)
                  return "The recipient list is full. Remove addresses before adding more.";
                edit(field, next);
                return undefined;
              }}
            />
          </div>
        )}
        <button
          type="button"
          className="icon-button quiet discard-draft"
          aria-label="Discard draft"
          title="Discard draft"
          disabled={busy}
          onClick={() => void discard()}
        >
          <Trash2 size={17} />
        </button>
      </footer>
      <output
        className={routine ? "compose-save-state" : "compose-save-error"}
        aria-hidden={routine || undefined}
        role={routine ? undefined : "alert"}
      >
        {status}
      </output>
    </>
  );
}
