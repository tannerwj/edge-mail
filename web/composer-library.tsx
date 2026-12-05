import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ContactRound, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import * as z from "zod/mini";
import { api } from "./api";
import { ContactGroups, type AddRecipients } from "./contact-groups";
import { WorkspaceDialog } from "./workspace-dialog";

const contact = z.object({ name: z.string(), address: z.string() });
const template = z.object({
  id: z.string(),
  name: z.string(),
  body: z.string(),
  subject: z.string(),
  rich: z.number(),
  format: z.nullish(z.string()),
});
export const templateList = z.object({ templates: z.array(template) });
const contactList = z.object({ contacts: z.array(contact) });
type Template = z.infer<typeof template>;
type Content = { subject: string; body: string; rich?: boolean; format?: string };

type Props = {
  box: string;
  content: Content;
  apply: (t: Template) => void;
  add: AddRecipients;
};
type Tab = "Templates" | "Contacts";

export function ComposerLibrary(props: Props) {
  const [tab, setTab] = useState<Tab>();
  return (
    <>
      {(
        [
          ["Templates", LayoutTemplate],
          ["Contacts", ContactRound],
        ] as const
      ).map(([label, Icon]) => (
        <button
          type="button"
          className="icon-button quiet"
          key={label}
          title={label}
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setTab(label)}
        >
          <Icon size={17} />
        </button>
      ))}
      {tab && (
        <WorkspaceDialog title={tab} compact onClose={() => setTab(undefined)}>
          <LibraryTabs {...props} tab={tab} close={() => setTab(undefined)} />
        </WorkspaceDialog>
      )}
    </>
  );
}
function LibraryTabs(props: Props & { tab: Tab; close: () => void }) {
  const [groups, setGroups] = useState(false);
  return (
    <>
      {props.tab === "Contacts" && (
        <div className="library-tabs" role="group" aria-label="Address book">
          <button className="quiet" aria-pressed={!groups} onClick={() => setGroups(false)}>
            Contacts
          </button>
          <button className="quiet" aria-pressed={groups} onClick={() => setGroups(true)}>
            Groups
          </button>
        </div>
      )}
      {groups ? (
        <ContactGroups box={props.box} add={props.add} close={props.close} />
      ) : (
        <LibraryPicker {...props} />
      )}
    </>
  );
}

function LibraryPicker({
  box,
  content,
  apply,
  add,
  tab,
  close,
}: Props & { tab: Tab; close: () => void }) {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [addError, setAddError] = useState("");
  const [creating, setCreating] = useState(false);
  const [picked, setPicked] = useState<Template>();
  const templates = tab === "Templates";
  const query = useQuery({
    queryKey: ["compose-library", box, tab, templates ? "" : search],
    queryFn: async () => {
      const base = "mailboxes/" + box;
      if (templates) return { ...templateList.parse(await api(base + "/library")), contacts: [] };
      return {
        ...contactList.parse(await api(base + "/contacts?q=" + encodeURIComponent(search))),
        templates: [],
      };
    },
  });
  const write = useMutation({
    mutationFn: async (data: object) => api("mailboxes/" + box + "/library", data),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["compose-library", box] });
      await client.invalidateQueries({ queryKey: ["compose-contacts", box] });
      setCreating(false);
      setPicked(undefined);
    },
  });
  const rows = templates
    ? (query.data?.templates ?? []).filter((t) =>
        (t.name + " " + t.subject).toLowerCase().includes(search.trim().toLowerCase()),
      )
    : (query.data?.contacts ?? []);
  return (
    <div className="library-picker">
      <div className="library-search">
        <input
          type="search"
          autoFocus
          value={search}
          placeholder={"Search " + tab.toLowerCase()}
          aria-label={"Search " + tab.toLowerCase()}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          type="button"
          className="icon-button quiet"
          aria-label={templates ? "Save draft as template" : "Add contact"}
          title={templates ? "Save draft as template" : "Add contact"}
          disabled={templates && !content.body.trim()}
          aria-expanded={creating}
          onClick={() => {
            setCreating(!creating);
            write.reset();
          }}
        >
          <Plus size={19} />
        </button>
      </div>
      {creating && (
        <LibraryForm
          templates={templates}
          pending={write.isPending}
          save={(fields) =>
            write.mutate(
              templates
                ? { action: "template_save", ...fields, ...content }
                : { action: "contact_save", ...fields },
            )
          }
        />
      )}
      <div className="library-results">
        {query.isPending && <p role="status">Loading…</p>}
        {query.data && !rows.length && (
          <p className="compose-note">{search ? "No matches" : "No saved " + tab.toLowerCase()}</p>
        )}
        {rows.map((row) => (
          <LibraryRow
            key={"id" in row ? row.id : row.address}
            row={row}
            picked={picked?.id}
            pending={write.isPending}
            choose={() => {
              if ("id" in row) setPicked(picked?.id === row.id ? undefined : row);
              else {
                const error = add([row.address]);
                if (error) setAddError(error);
                else close();
              }
            }}
            remove={write.mutate}
          />
        ))}
      </div>
      {picked && (
        <div className="library-preview">
          <p>{picked.body}</p>
          <button
            type="button"
            onClick={() => {
              apply(picked);
              close();
            }}
          >
            Use template
          </button>
        </div>
      )}
      <LibraryError error={query.error ?? write.error} message={addError} />
    </div>
  );
}

function LibraryError({ error, message }: { error: Error | null; message: string }) {
  const detail = error?.message || message;
  return detail ? <p role="alert">{detail}</p> : null;
}

function LibraryForm({
  templates,
  pending,
  save,
}: {
  templates: boolean;
  pending: boolean;
  save: (fields: Record<string, FormDataEntryValue>) => void;
}) {
  return (
    <form
      className="library-create"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        save(fields);
      }}
    >
      <label>
        {templates ? "Template name" : "Contact name"}
        <input name="name" maxLength={templates ? 80 : 100} required autoFocus />
      </label>
      {!templates && (
        <label>
          Contact email <input name="address" type="email" required />
        </label>
      )}
      <button disabled={pending}>{templates ? "Save template" : "Save contact"}</button>
    </form>
  );
}
function LibraryRow({
  row,
  picked,
  pending,
  choose,
  remove,
}: {
  row: Template | z.infer<typeof contact>;
  picked?: string;
  pending: boolean;
  choose: () => void;
  remove: (data: object) => void;
}) {
  return (
    <div className="library-row">
      <button
        type="button"
        className="quiet library-item"
        aria-expanded={"id" in row ? picked === row.id : undefined}
        onClick={choose}
      >
        <strong>{row.name || ("address" in row ? row.address : row.subject)}</strong>
        <small>{"id" in row ? row.subject : row.address}</small>
      </button>
      <button
        type="button"
        className="icon-button quiet"
        disabled={pending}
        aria-label={"id" in row ? "Delete template " + row.name : "Remove contact " + row.address}
        title={"id" in row ? "Delete template" : "Remove contact"}
        onClick={() =>
          remove(
            "id" in row
              ? { action: "template_remove", id: row.id }
              : { action: "contact_remove", address: row.address },
          )
        }
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}
