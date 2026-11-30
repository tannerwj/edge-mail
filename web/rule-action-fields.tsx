import { RuleRecipient } from "./rule-recipient";
import { useState } from "react";
import type { Destination } from "./destinations";

function ForwardFields({ destinations }: { destinations: Destination[] }) {
  const [mode, setMode] = useState("relay");
  return (
    <>
      <label>
        Forward to
        <select name="destination">
          {destinations.map((d) => (
            <option key={d.id} value={d.id}>
              {d.address}
            </option>
          ))}
        </select>
      </label>
      <label>
        Delivery mode
        <select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="relay">Relay original (header conditions)</option>
          <option value="resend">Send from mailbox with original attached</option>
        </select>
      </label>
      {mode === "resend" && (
        <label>
          <input type="checkbox" name="replyThrough" /> Allow one reply through the mailbox within
          seven days
        </label>
      )}
      <label>
        Also add label (optional)
        <input name="alsoLabel" maxLength={80} />
      </label>
      <p>
        Relay preserves the original sender. Sending from the mailbox uses its sending quota. Both
        require authenticated, non-automated mail.
      </p>
    </>
  );
}

export function RuleActionFields({
  action,
  canNotify,
  destinations,
  path,
}: {
  action: string;
  canNotify: boolean;
  destinations: Destination[];
  path: string;
}) {
  return (
    <>
      {action === "request_draft" && (
        <p>
          Matching mail gets an Agent reply requested label. Your connected agent can watch for that
          label and save a private draft.
        </p>
      )}
      {canNotify && ["notify", "webhook", "agent_notify"].includes(action) && (
        <RuleRecipient path={path} action={action} />
      )}
      {action === "snooze" && (
        <label>
          Snooze for (minutes)
          <input type="number" min="1" max="525600" defaultValue="60" name="minutes" required />
        </label>
      )}
      {action === "auto_reply" && (
        <>
          <label>
            Starts (optional)
            <input type="datetime-local" name="starts_at" />
          </label>
          <label>
            Ends (optional)
            <input type="datetime-local" name="ends_at" />
          </label>
          <label>
            Vacation message
            <textarea name="template" maxLength={4000} required />
          </label>
          <label>
            Days between replies to the same sender
            <input type="number" min="1" max="30" name="interval" defaultValue="7" required />
          </label>
        </>
      )}
      {action === "forward" && <ForwardFields destinations={destinations} />}
      {action === "label" && (
        <label>
          Rule label
          <input name="label" maxLength={80} required />
        </label>
      )}
    </>
  );
}
