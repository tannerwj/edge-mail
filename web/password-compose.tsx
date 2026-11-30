import { useRef, useState, type FormEvent } from "react";
import { lockWithPassword } from "./password-crypto";
import { privateField } from "./pgp-form";
import { WorkspaceDialog } from "./workspace-dialog";
import type { ProtectedDraftInput } from "./draft-state";

export default function PasswordCompose({
  to,
  close,
  protect,
}: {
  to: string;
  close: () => void;
  protect: (input: ProtectedDraftInput) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const prepared = useRef<ProtectedDraftInput | undefined>(undefined);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      prepared.current ??= {
        to: privateField(form, "to").trim(),
        lifetime: Number(form.querySelector("select")?.value),
        payload: await lockWithPassword(
          privateField(form, "subject"),
          privateField(form, "body"),
          privateField(form, "password"),
        ),
      };
      await protect(prepared.current);
      form.reset();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not protect this draft.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <WorkspaceDialog title="Protect with a password" compact onClose={busy ? () => {} : close}>
      <form
        className="pgp-form"
        autoComplete="off"
        onChange={() => {
          prepared.current = undefined;
        }}
        onSubmit={(event) => void submit(event)}
      >
        <fieldset disabled={busy}>
          <label>
            To <input type="email" data-private-field="to" defaultValue={to} required />
          </label>
          <label>
            Private subject{" "}
            <input data-private-field="subject" maxLength={998} spellCheck={false} required />
          </label>
          <label>
            Private message{" "}
            <textarea
              data-private-field="body"
              rows={5}
              maxLength={48000}
              spellCheck={false}
              required
            />
          </label>
          <label>
            Password{" "}
            <input
              type="password"
              data-private-field="password"
              minLength={12}
              maxLength={256}
              autoComplete="off"
              required
            />
          </label>
          <label>
            Expires after sending{" "}
            <select defaultValue="7">
              <option value="1">1 day</option>
              <option value="7">1 week</option>
              <option value="30">1 month (30 days)</option>
            </select>
          </label>
          <small>Share the password separately. The recipient receives only a link.</small>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="pgp-actions">
          <button disabled={busy}>{busy ? "Encrypting…" : "Encrypt draft"}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
