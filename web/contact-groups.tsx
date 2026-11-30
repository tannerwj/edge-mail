import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";

export type AddRecipients = (addresses: string[], field?: "to" | "bcc") => string | undefined;
const group = z.object({ name: z.string(), addresses: z.array(z.string()) });
const list = z.object({ groups: z.array(group) });
type Group = z.infer<typeof group>;

export function ContactGroups({
  box,
  add,
  close,
}: {
  box: string;
  add: AddRecipients;
  close: () => void;
}) {
  const [editing, setEditing] = useState<Group>();
  const [search, setSearch] = useState("");
  const [addError, setAddError] = useState("");
  const client = useQueryClient();
  const key = ["contact-groups", box];
  const base = "mailboxes/" + box;
  const query = useQuery({
    queryKey: key,
    queryFn: async () => list.parse(await api(base + "/contact-groups")),
  });
  const write = useMutation({
    mutationFn: (data: object) => api(base + "/library", data),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
      setEditing(undefined);
    },
  });
  const groups = query.data?.groups.filter((row) =>
    row.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="library-picker">
      <div className="library-search">
        <input
          type="search"
          placeholder="Search groups"
          aria-label="Search groups"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          type="button"
          className="quiet"
          onClick={() => setEditing({ name: "", addresses: [] })}
        >
          New group
        </button>
      </div>
      {editing && (
        <form
          className="library-create"
          key={editing.name}
          onSubmit={(event) => {
            event.preventDefault();
            write.mutate({
              action: "group_save",
              ...Object.fromEntries(new FormData(event.currentTarget)),
            });
          }}
        >
          <label>
            Group name{" "}
            <input
              name="name"
              maxLength={80}
              required
              readOnly={!!editing.name}
              defaultValue={editing.name}
            />
          </label>
          <label>
            Addresses{" "}
            <textarea
              name="addresses"
              required
              maxLength={16000}
              placeholder="One per line"
              defaultValue={editing.addresses.join("\n")}
            />
          </label>
          <div>
            <button disabled={write.isPending}>Save group</button>{" "}
            <button type="button" className="quiet" onClick={() => setEditing(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {groups?.length === 0 && <p>{search ? "No matching groups" : "No saved groups"}</p>}
      {(query.error || write.error || addError) && (
        <p role="alert">{(query.error || write.error)?.message || addError}</p>
      )}
      {groups?.map((row) => (
        <GroupRow
          key={row.name}
          row={row}
          busy={write.isPending}
          choose={(field) => {
            const error = add(row.addresses, field);
            if (error) setAddError(error);
            else close();
          }}
          edit={() => setEditing(row)}
          remove={() => write.mutate({ action: "group_remove", name: row.name })}
        />
      ))}
    </div>
  );
}

function GroupRow({
  row,
  busy,
  choose,
  edit,
  remove,
}: {
  row: Group;
  busy: boolean;
  choose: (field: "bcc" | "to") => void;
  edit: () => void;
  remove: () => void;
}) {
  return (
    <div className="library-create">
      <strong>
        {row.name} · {row.addresses.length}
      </strong>
      <div>
        <button type="button" className="quiet" onClick={() => choose("bcc")}>
          Add to Bcc
        </button>
        <button type="button" className="quiet" onClick={() => choose("to")}>
          Add to To
        </button>
        <button type="button" className="quiet" onClick={edit}>
          Edit
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={remove}>
          Remove
        </button>
      </div>
    </div>
  );
}
