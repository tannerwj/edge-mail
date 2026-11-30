import { lazy, Suspense, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { pgpSubject } from "../src/pgp-format";
import type { Draft } from "./draft-state";

const PgpCompose = lazy(() => import("./pgp-compose"));
const PgpRead = lazy(() => import("./pgp-read"));

export function PgpDraftOption({
  to,
  update,
}: {
  to: string;
  update: (patch: Partial<Draft["content"]>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="quiet icon-button"
        title="Encrypt with OpenPGP"
        aria-label="Encrypt with OpenPGP"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <LockKeyhole size={17} />
      </button>
      {open && (
        <Suspense fallback={<span role="status">Opening OpenPGP…</span>}>
          <PgpCompose
            to={to}
            close={() => setOpen(false)}
            encrypted={(recipient, body) => {
              update({
                pgp: true,
                subject: pgpSubject,
                to: recipient,
                body,
                include_signature: false,
              });
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export function ProtectedDraft({ to, from }: { to: string; from?: string }) {
  return (
    <div className="pgp-protected">
      <span>
        <LockKeyhole size={17} /> Encrypted draft
      </span>
      <dl>
        {from && (
          <div>
            <dt>From</dt>
            <dd>{from}</dd>
          </div>
        )}
        <div>
          <dt>To</dt>
          <dd>{to}</dd>
        </div>
      </dl>
      <small>
        The private subject and message are encrypted. To change them, start a new encrypted draft.
      </small>
    </div>
  );
}

export function PgpMessage({ box, id }: { box: string; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="quiet pgp-open"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <LockKeyhole size={17} /> Open encrypted message
      </button>
      {open && (
        <Suspense fallback={<span role="status">Opening OpenPGP…</span>}>
          <PgpRead box={box} id={id} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
