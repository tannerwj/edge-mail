import { lazy, Suspense, useState } from "react";
import { KeyRound, LockKeyhole } from "lucide-react";
import { pgpSubject } from "../src/pgp-format";
import type { Draft, ProtectedDraftInput } from "./draft-state";

const PgpCompose = lazy(() => import("./pgp-compose"));
const PasswordCompose = lazy(() => import("./password-compose"));
const PgpRead = lazy(() => import("./pgp-read"));

function PgpDraftOption({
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

function PasswordDraftOption({
  to,
  protect,
}: {
  to: string;
  protect: (draft: ProtectedDraftInput) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="quiet icon-button"
        title="Protect with a password"
        aria-label="Protect with a password"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <KeyRound size={17} />
      </button>
      {open && (
        <Suspense fallback={null}>
          <PasswordCompose to={to} protect={protect} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

export function DraftEncryption({
  available,
  draft,
  content,
  update,
  protect,
}: {
  available: boolean;
  draft: Draft;
  content: Draft["content"];
  update: (patch: Partial<Draft["content"]>) => void;
  protect: (input: ProtectedDraftInput) => Promise<void>;
}) {
  if (
    !available ||
    draft.parent ||
    content.subject ||
    content.body ||
    content.files?.length ||
    content.cc ||
    content.bcc
  )
    return null;
  return (
    <span className="compose-encryption">
      <PgpDraftOption to={content.to} update={update} />
      <PasswordDraftOption to={content.to} protect={protect} />
    </span>
  );
}
export function ProtectedDraft({
  to,
  from,
  password,
}: {
  to: string;
  from?: string;
  password?: boolean;
}) {
  return (
    <div className="pgp-protected">
      <span>
        <LockKeyhole size={17} /> {password ? "Password-protected draft" : "Encrypted draft"}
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
