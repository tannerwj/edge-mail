import { DraftEncryption, ProtectedDraft } from "./pgp-entry";
import { WorkRow } from "./work-row";
import { WorkFilter, useWorkFilter } from "./work-filter";
import { SendingMailbox } from "./sending-mailbox";
import { useDraftActions } from "./draft-actions";
import { DraftRecipients } from "./recipients";
import { ComposeToolbar } from "./compose-toolbar";
import { schema, useDraftAutosave, type Draft, draftPath } from "./draft-state";
import { FilePenLine, Reply, ReplyAll, Forward } from "lucide-react";
import { ComposeWindow } from "./compose-window";
import type { WindowActions } from "./compose-desk";
import { MailFolder } from "./mail-folder";
import { Formatting } from "./formatting";
import { FromIdentity, useIdentities } from "./identities";
import { ComposeFiles } from "./compose-files";
import { useDraftLink } from "./navigation";
import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { ulid } from "ulid";
import * as z from "zod/mini";
import { api, type Box } from "./api";
const lists = z.object({
  drafts: z.array(
    z.object({
      id: z.string(),
      subject: z.string(),
      recipient: z.optional(z.string()),
      updated_at: z.string(),
    }),
  ),
});
export function NewDraft({
  box,
  parent,
  mode,
  title,
}: {
  box: Box;
  title: string;
  parent?: string;
  mode?: string;
}) {
  const shortcut =
    mode === "reply-all" ? "a" : mode === "reply" ? "r" : mode === "forward" ? "f" : "c";
  const draftLink = useDraftLink();
  const navigate = useNavigate(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key = useRef("");
  async function create() {
    setBusy(true);
    setError("");
    key.current ||= ulid();
    try {
      const draft = schema.parse(await api(draftPath(box.id), { id: key.current, parent, mode }));
      await navigate(draftLink(box.id, draft.id, shortcut));
      key.current = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open draft");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button data-shortcut={shortcut} disabled={busy} onClick={() => void create()}>
        {mode === "reply" ? (
          <Reply size={16} />
        ) : mode === "reply-all" ? (
          <ReplyAll size={16} />
        ) : mode === "forward" ? (
          <Forward size={16} />
        ) : null}
        {title}
      </button>
      {error && <output role="alert">{error}</output>}
    </>
  );
}
export function Drafts({ box }: { box: Box }) {
  const draftLink = useDraftLink();
  const filter = useWorkFilter();
  const list = useQuery({
    queryKey: ["drafts", box.id],
    refetchOnMount: "always",
    queryFn: async () => lists.parse(await api(draftPath(box.id))),
  });
  const rows = list.data?.drafts.filter((draft) => filter.match(draft.subject, draft.recipient));
  return (
    <MailFolder
      title="Drafts"
      mailbox={box.address}
      refresh={() => void list.refetch()}
      filter={<WorkFilter {...filter.input} />}
    >
      {!rows ? (
        <p role="status">{list.error?.message || "Loading…"}</p>
      ) : rows.length === 0 ? (
        <p className="empty">{filter.active ? "No matches in this list." : "No drafts yet."}</p>
      ) : (
        rows.map((draft) => (
          <WorkRow
            key={draft.id}
            icon={FilePenLine}
            href={draftLink(box.id, draft.id)}
            title={draft.subject || "Untitled draft"}
            recipient={draft.recipient}
            stamp={draft.updated_at}
          />
        ))
      )}
    </MailFolder>
  );
}
export function DraftDialog({
  box,
  id,
  controls,
}: {
  box: Box;
  id: string;
  controls: WindowActions;
}) {
  const router = useRouter(),
    client = useQueryClient();
  const current = useQuery({
    queryKey: ["draft", box.id, id],
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => schema.parse(await api(draftPath(box.id) + "/" + id)),
  });
  const dismissed = useRef(false);
  function close() {
    if (dismissed.current) return;
    dismissed.current = true;
    const draftURL = router.state.location.pathname;
    const shortcut = router.state.location.state.composeShortcut;
    if (router.state.location.pathname.endsWith("/drafts/" + id)) {
      const unsubscribe = router.subscribe("onRendered", () => {
        unsubscribe();
        requestAnimationFrame(() => {
          const trigger =
            shortcut &&
            [...document.querySelectorAll<HTMLElement>("[data-shortcut]")].find(
              (el) => el.dataset.shortcut === shortcut,
            );
          const row = [...document.querySelectorAll<HTMLAnchorElement>(".queue-row[href]")].find(
            (el) => el.pathname === draftURL,
          );
          (trigger || row)?.focus({ preventScroll: true });
        });
      });
    }
    void client.invalidateQueries({ queryKey: ["drafts"] });
    controls.close();
  }
  return current.data ? (
    <Editor key={id} box={box} draft={current.data} controls={controls} close={close} />
  ) : (
    <ComposeWindow controls={controls} close={close}>
      <p role="status">{current.error?.message || "Opening draft…"}</p>
    </ComposeWindow>
  );
}
function DraftEnvelope({
  box,
  content,
  edit,
  identities,
  mailbox,
  encryption,
}: {
  box: Box;
  content: Draft["content"];
  edit: ReturnType<typeof useDraftAutosave>["edit"];
  identities: ReturnType<typeof useIdentities>;
  mailbox: ReactNode;
  encryption?: ReactNode;
}) {
  return (
    <>
      {identities.error && (
        <p className="compose-note" role="alert">
          Could not load From addresses.{" "}
          <button type="button" className="quiet" onClick={() => void identities.refetch()}>
            Retry
          </button>
        </p>
      )}
      <div className="compose-routing">
        {mailbox}
        <FromIdentity
          box={box}
          choice={content}
          options={identities.data ?? []}
          select={(v) => edit("from", v)}
          signature={(v) => edit("include_signature", v)}
        />
      </div>
      <DraftRecipients box={box.id} content={content} edit={edit} />
      <div className="compose-subject">
        <label>
          Subject
          <input
            value={content.subject}
            maxLength={998}
            onChange={(e) => edit("subject", e.target.value)}
          />
        </label>
        {encryption}
      </div>
    </>
  );
}
function Editor({
  box,
  draft,
  controls,
  close,
}: {
  box: Box;
  draft: Draft;
  controls: WindowActions;
  close: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [moving, setMoving] = useState(false);
  const filesRef = useRef<HTMLDivElement>(null);
  const editor = useDraftAutosave(box, draft);
  const { content, status, state, edit, update, save, discardUnsaved } = editor;
  const identities = useIdentities(box.id, !!box.send_from);
  const identityReady = !!identities.data?.some(
    (identity) => !content.from || identity.from === content.from,
  );
  const { delay, setDelay, submitting, canSend, send, discard, reminder, setReminder } =
    useDraftActions(box, draft, editor, controls, { uploading, identityReady });
  async function dismiss() {
    if (moving || uploading || submitting) return;
    await save();
    if (state.current.saved === state.current.latest) return close();
    if (window.confirm("Your latest edits could not be saved. Close and discard those edits?")) {
      discardUnsaved();
      close();
    }
  }
  return (
    <ComposeWindow
      controls={controls}
      close={() => void dismiss()}
      subject={content.subject}
      save={save}
      send={() => {
        if (!moving) void send();
      }}
    >
      <div className="composer">
        <div className="compose-fields" ref={filesRef} inert={submitting || moving}>
          {content.pgp || content.protectedId ? (
            <ProtectedDraft
              password={!!content.protectedId}
              to={content.to}
              from={content.from || identities.data?.[0]?.from}
            />
          ) : (
            <>
              <DraftEnvelope
                box={box}
                content={content}
                edit={edit}
                identities={identities}
                mailbox={
                  <SendingMailbox {...{ box, draft, controls, editor, uploading, setMoving }} />
                }
                encryption={
                  <DraftEncryption
                    available={!!box.send_from}
                    draft={draft}
                    content={content}
                    update={update}
                    protect={editor.protect}
                  />
                }
              />
              <Formatting value={content} showTools={formatting} change={update} />
              <div className="compose-accessories">
                <ComposeFiles
                  box={box.id}
                  draft={draft.id}
                  files={content.files || []}
                  busy={uploading || submitting}
                  uploading={setUploading}
                  update={(files) => edit("files", files)}
                />
              </div>
            </>
          )}
          {!box.send_from && <p className="compose-note">This mailbox has no sending address.</p>}
          {reminder && (
            <AttachmentReminder
              scheduled={reminder.scheduledFor}
              attach={() => {
                setReminder(undefined);
                filesRef.current?.querySelector<HTMLInputElement>("input[type=file]")?.click();
              }}
              send={() => void send(reminder.scheduledFor, true)}
            />
          )}
          <ComposeToolbar
            {...{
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
              delay,
              setDelay,
              discard,
              attach: () =>
                filesRef.current?.querySelector<HTMLInputElement>("input[type=file]")?.click(),
            }}
          />
        </div>
      </div>
    </ComposeWindow>
  );
}

function AttachmentReminder({
  scheduled,
  attach,
  send,
}: {
  scheduled?: number;
  attach: () => void;
  send: () => void;
}) {
  return (
    <div className="attachment-reminder" role="alert">
      <strong>Did you mean to attach a file?</strong>
      <button type="button" onClick={attach}>
        Add attachment
      </button>
      <button type="button" onClick={send}>
        {scheduled ? "Schedule anyway" : "Send anyway"}
      </button>
    </div>
  );
}
