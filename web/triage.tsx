import {
  Archive,
  Star,
  Mail,
  MailOpen,
  Ellipsis,
  Info,
  Printer,
  Workflow,
  Ban,
  BellOff,
} from "lucide-react";
import { fileMessages, refreshMail } from "./triage-notice";
import { EraseMessage } from "./erasure";
import React, { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api, type Box, type detailSchema } from "./api";
import { destination, type MailView } from "./navigation";
import { WorkspaceDialog } from "./workspace-dialog";
import { RuleExplanation } from "./rule-explanation";

type Detail = ReturnType<typeof detailSchema.parse>;
type Panel = "Message actions" | "Delivery details" | "Why is this here?";

function TriageButtons({
  message,
  change,
}: {
  message: Detail;
  change: (field: string, value: boolean | string) => void;
}) {
  return (
    <>
      <button
        type="button"
        title={message.starred ? "Unstar" : "Star"}
        aria-label={message.starred ? "Unstar" : "Star"}
        aria-pressed={!!message.starred}
        onClick={() => change("starred", !message.starred)}
      >
        <Star size={17} fill={message.starred ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        aria-label={message.is_read ? "Mark unread" : "Mark read"}
        title={message.is_read ? "Mark unread" : "Mark read"}
        onClick={() => change("is_read", !message.is_read)}
      >
        {message.is_read ? <Mail size={17} /> : <MailOpen size={17} />}
      </button>
      {message.folder !== "sent" && message.folder !== "archive" && (
        <button
          title="Archive"
          aria-label="Archive"
          data-shortcut="e"
          onClick={() => change("folder", "archive")}
        >
          <Archive size={17} />
        </button>
      )}
    </>
  );
}
export function Actions({
  box,
  message,
  view,
  extra,
}: {
  box: Box;
  message: Detail;
  view: MailView;
  extra?: ReactNode;
}) {
  const client = useQueryClient(),
    navigate = useNavigate();
  const archive = useMutation({
    mutationFn: () => fileMessages([message.id], "folder", "archive"),
    onSuccess: async () => {
      await refreshMail(client);
      await navigate(destination({ ...view, box: box.id, message: undefined }));
      requestAnimationFrame(() => {
        (
          document.querySelector<HTMLElement>(".conversation-scroll .item") ||
          document.querySelector<HTMLElement>('[data-shortcut="/"]')
        )?.focus();
      });
    },
  });
  const save = useMutation({
    mutationFn: (data: { field: string; value: boolean | string }) => {
      const mailbox = "mailboxes/" + box.id;
      if (data.field === "senderBlock")
        return api(mailbox + "/screening", {
          pattern: message.sender,
          disposition: data.value ? "block" : "remove",
        });
      if (data.field === "threadMute")
        return api(mailbox + "/reminders", {
          ids: [message.thread?.thread_id],
          action: "thread_mute",
          muted: data.value,
        });
      if (data.field === "feedback")
        return api(mailbox + "/screening/" + message.id, { spam: data.value });
      return api(mailbox + "/messages/" + message.id, data);
    },
    onSuccess: async () => {
      await refreshMail(client);
    },
  });
  const [label, setLabel] = useState("");
  const [panel, setPanel] = useState<Panel>();
  const change = (field: string, value: string | boolean) => save.mutate({ field, value });
  return (
    <>
      <div className="reader-buttons">
        {!!box.can_edit && (
          <fieldset disabled={save.isPending || archive.isPending}>
            <legend>Organize message</legend>
            <TriageButtons
              message={message}
              change={(field, value) =>
                field === "folder" ? archive.mutate() : change(field, value)
              }
            />
          </fieldset>
        )}
        {!!box.can_edit && !["sent", "trash"].includes(message.folder) && (
          <button
            hidden
            data-shortcut="#"
            disabled={save.isPending}
            onClick={() => change("folder", "trash")}
          >
            Move to Trash
          </button>
        )}
        {extra}
        <button
          type="button"
          title="Message actions"
          aria-label="Message actions"
          aria-haspopup="dialog"
          onClick={() => setPanel("Message actions")}
        >
          <Ellipsis size={19} />
        </button>
      </div>
      {panel && (
        <MessagePanel
          {...{ panel, setPanel, box, message, change, label, setLabel }}
          busy={save.isPending}
          error={save.error}
          add={() =>
            save.mutate({ field: "label", value: label }, { onSuccess: () => setLabel("") })
          }
        />
      )}
      <div className="reader-labels">
        {message.labels.map((l) =>
          box.can_edit ? (
            <button
              className="tag"
              key={l}
              disabled={save.isPending}
              onClick={() => change("unlabel", l)}
              aria-label={"Remove label " + l}
            >
              {l} ×
            </button>
          ) : (
            <span className="tag" key={l}>
              {l}
            </span>
          ),
        )}
      </div>
      {archive.error && <p role="alert">{archive.error.message}</p>}
      {save.error && !panel && <p role="alert">{save.error.message}</p>}
    </>
  );
}

function MessagePanel({
  panel,
  setPanel,
  box,
  message,
  change,
  label,
  setLabel,
  busy,
  error,
  add,
}: {
  panel: Panel;
  setPanel: (panel?: Panel) => void;
  box: Box;
  message: Detail;
  change: (field: string, value: boolean | string) => void;
  label: string;
  setLabel: (value: string) => void;
  busy: boolean;
  error: Error | null;
  add: () => void;
}) {
  return (
    <WorkspaceDialog key={panel} title={panel} compact onClose={() => setPanel(undefined)}>
      {panel === "Message actions" && (
        <div className="message-inspector">
          <div className="message-commands">
            <button className="quiet" type="button" onClick={() => setPanel("Delivery details")}>
              <Info size={16} /> Delivery details
            </button>
            <button className="quiet" type="button" onClick={() => setPanel("Why is this here?")}>
              <Workflow size={16} /> Why is this here?
            </button>
            {!!box.can_edit && message.thread && (
              <button
                className="quiet"
                type="button"
                disabled={busy}
                onClick={() => change("threadMute", !message.thread?.muted)}
              >
                <BellOff size={16} />{" "}
                {message.thread.muted ? "Unmute conversation" : "Mute conversation"}
              </button>
            )}
            {!!box.can_forward && message.deliveries.length > 0 && message.sender.includes("@") && (
              <button
                className="quiet"
                type="button"
                disabled={busy}
                onClick={() => change("senderBlock", !message.sender_blocked)}
              >
                <Ban size={16} /> {message.sender_blocked ? "Unblock sender" : "Block sender"}
              </button>
            )}
            <button
              className="quiet"
              type="button"
              onClick={() => {
                setPanel(undefined);
                requestAnimationFrame(() => window.print());
              }}
            >
              <Printer size={16} /> Print message
            </button>
          </div>
          {!!box.can_edit && (
            <Organize {...{ message, change, label, setLabel }} busy={busy} add={add} />
          )}
          {!!box.can_forward && ["spam", "trash"].includes(message.folder) && (
            <EraseMessage key={message.id} box={box.id} id={message.id} />
          )}
          {error && <p role="alert">{error.message}</p>}
        </div>
      )}
      {panel === "Delivery details" && <DeliveryDetails message={message} />}
      {panel === "Why is this here?" && <RuleExplanation box={box.id} id={message.id} />}
    </WorkspaceDialog>
  );
}

function Organize({
  message,
  change,
  label,
  setLabel,
  busy,
  add,
}: {
  message: Detail;
  change: (field: string, value: string | boolean) => void;
  label: string;
  setLabel: (value: string) => void;
  busy: boolean;
  add: () => void;
}) {
  return (
    <fieldset className="message-organize" disabled={busy}>
      <legend>Move or label</legend>
      <label>
        Move to
        <select value={message.folder} onChange={(event) => change("folder", event.target.value)}>
          {[
            ...(message.folder === "sent" ? ["sent"] : []),
            "inbox",
            "archive",
            "spam",
            "trash",
          ].map((name) => (
            <option key={name} value={name}>
              {name[0].toUpperCase() + name.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (label.trim()) add();
        }}
      >
        <input
          aria-label="Label name"
          placeholder="Label name"
          value={label}
          maxLength={80}
          onChange={(event) => setLabel(event.target.value)}
        />
        <button disabled={!label.trim()}>Add label</button>
      </form>
      {message.folder !== "sent" && (
        <button
          className="quiet"
          type="button"
          onClick={() => change("feedback", message.folder !== "spam")}
        >
          {message.folder === "spam" ? "Not spam" : "Report spam"}
        </button>
      )}
      {message.folder !== "sent" && message.folder !== "trash" && (
        <button type="button" className="quiet" onClick={() => change("folder", "trash")}>
          Move to Trash
        </button>
      )}
    </fieldset>
  );
}
function DeliveryDetails({ message }: { message: Detail }) {
  return (
    <div className="message-inspector">
      {message.screening && <p>{message.screening}</p>}
      {!message.deliveries.length && <p>No inbound delivery records.</p>}
      {message.deliveries.map((item) => (
        <div className="delivery-record" key={item.id}>
          <strong>{item.envelope_to}</strong>
          <small>
            {item.kind} ·{" "}
            {Object.entries(JSON.parse(item.auth))
              .map(([key, value]) => key.toUpperCase() + " " + value)
              .join(" · ") || "Authentication unknown"}
          </small>
        </div>
      ))}
    </div>
  );
}
