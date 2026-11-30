import { useState, type FormEvent } from "react";
import { privateField } from "./pgp-form";
import { WorkspaceDialog } from "./workspace-dialog";
import { openEncrypted } from "./pgp-crypto";

export default function PgpRead({
  box,
  id,
  close,
}: {
  box: string;
  id: string;
  close: () => void;
}) {
  const [open, setOpen] = useState<Awaited<ReturnType<typeof openEncrypted>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    setBusy(true);
    try {
      const source = await fetch("/api/mailboxes/" + box + "/pgp/" + id, {
        redirect: "error",
        cache: "no-store",
      });
      if (!source.ok) throw Error("Could not load the encrypted message.");
      const value = await openEncrypted(
        await source.arrayBuffer(),
        privateField(form, "key"),
        privateField(form, "passphrase"),
      );
      form.reset();
      setOpen(value);
    } catch {
      setError("Could not decrypt with that private key and passphrase.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <WorkspaceDialog title="Open encrypted message" compact onClose={close}>
      {open ? (
        <section className="pgp-form">
          {open.subject && <h2>{open.subject}</h2>}
          <small>Decrypted in this browser. Sender identity unverified.</small>
          <p className="pgp-private-text">{open.body}</p>
          {open.files.map((file) => (
            <button
              className="quiet"
              key={file.id}
              type="button"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([file.bytes.slice().buffer], { type: "application/octet-stream" }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = file.name;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download {file.name}
            </button>
          ))}
        </section>
      ) : (
        <form className="pgp-form" autoComplete="off" onSubmit={(event) => void read(event)}>
          <p>Your private key and passphrase stay in this browser.</p>
          <label>
            OpenPGP private key{" "}
            <textarea
              data-private-field="key"
              rows={5}
              maxLength={131072}
              required
              spellCheck={false}
            />
          </label>
          <label>
            Key passphrase{" "}
            <input
              data-private-field="passphrase"
              type="password"
              autoComplete="off"
              maxLength={4096}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>{busy ? "Decrypting…" : "Decrypt locally"}</button>
        </form>
      )}
    </WorkspaceDialog>
  );
}
