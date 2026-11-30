import { useState, type FormEvent } from "react";
import { privateField } from "./pgp-form";
import { WorkspaceDialog } from "./workspace-dialog";
import { encryptBody, publicKey } from "./pgp-crypto";

export default function PgpCompose({
  to,
  close,
  encrypted,
}: {
  to: string;
  close: () => void;
  encrypted: (to: string, body: string) => void;
}) {
  const [confirm, setConfirm] = useState<{
    key: Awaited<ReturnType<typeof publicKey>>;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      if (!confirm) {
        const key = await publicKey(privateField(form, "key"));
        const address = privateField(form, "to").trim().toLowerCase();
        const matches = key
          .getUserIDs()
          .some((id) => (/<([^<>]+)>$/.exec(id)?.[1] ?? id).toLowerCase() === address);
        if (!matches) throw Error("The recipient address does not appear on that public key.");
        setConfirm({ key });
      } else {
        const body = await encryptBody({
          subject: privateField(form, "subject"),
          body: privateField(form, "body"),
          recipient: confirm.key,
          ownKey: privateField(form, "ownKey"),
        });
        encrypted(privateField(form, "to").trim(), body);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not encrypt this message.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <WorkspaceDialog title="Encrypt with OpenPGP" compact onClose={close}>
      <form className="pgp-form" autoComplete="off" onSubmit={(event) => void submit(event)}>
        <fieldset hidden={!!confirm}>
          <legend>Private message</legend>
          <small>Private text stays here until you encrypt. Closing this dialog clears it.</small>
          <label>
            To <input type="email" data-private-field="to" required defaultValue={to} />
          </label>
          <label>
            Private subject <input data-private-field="subject" maxLength={998} required />
          </label>
          <label>
            Private message{" "}
            <textarea data-private-field="body" rows={5} maxLength={48000} required />
          </label>
          <label>
            Recipient public key{" "}
            <textarea data-private-field="key" rows={3} maxLength={131072} required />
          </label>
          <details>
            <summary>Keep a copy you can decrypt</summary>
            <label>
              Your public key <textarea data-private-field="ownKey" rows={3} maxLength={131072} />
            </label>
          </details>
        </fieldset>
        {confirm && (
          <>
            <p>Confirm this fingerprint with the recipient before encrypting.</p>
            <code className="pgp-fingerprint">
              {confirm.key
                .getFingerprint()
                .toUpperCase()
                .match(/.{1,4}/g)
                ?.join(" ")}
            </code>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="pgp-actions">
          {confirm && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => setConfirm(undefined)}
            >
              Back
            </button>
          )}
          <button disabled={busy}>{confirm ? "Encrypt draft" : "Check public key"}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
