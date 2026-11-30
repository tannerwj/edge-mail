import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import { Status } from "./mail-display";
import { ReceivingAddresses } from "./disposable";

const row = z.object({
  address: z.string(),
  kind: z.nullable(z.string()),
  sends: z.boolean(),
  purpose: z.string(),
});
function AddressRow({ entry, box }: { entry: z.infer<typeof row>; box: Box }) {
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (purpose: string) =>
      api("mailboxes/" + box.id + "/addresses", { address: entry.address, purpose }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["addresses", box.id] });
      await client.invalidateQueries({ queryKey: ["identities", box.id] });
      setEditing(false);
    },
  });
  return (
    <article className="mailbox-address">
      <header>
        <strong>{entry.address}</strong>
        {!!box.can_forward && !editing && (
          <button
            type="button"
            className="icon-button quiet"
            aria-label={entry.purpose ? "Edit note" : "Add note"}
            title={entry.purpose ? "Edit note" : "Add note"}
            onClick={() => setEditing(true)}
          >
            {entry.purpose ? <Pencil size={15} /> : <Plus size={15} />}
          </button>
        )}
      </header>
      <div className="address-meta">
        {entry.kind === "primary" && <span>Primary</span>}
        {entry.kind && (
          <span>{entry.kind === "primary" ? "Receives mail" : "Receiving alias"}</span>
        )}
        {entry.sends && <span>From address</span>}
      </div>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const purpose = new FormData(e.currentTarget).get("purpose");
            if (typeof purpose === "string") save.mutate(purpose);
          }}
        >
          <label>
            Address note
            <input
              name="purpose"
              maxLength={120}
              placeholder="e.g. Orders and shipping updates"
              defaultValue={entry.purpose}
              autoFocus
            />
          </label>
          <button disabled={save.isPending}>Save note</button>
          <button type="button" disabled={save.isPending} onClick={() => setEditing(false)}>
            Cancel
          </button>
          {save.error && <p role="alert">{save.error.message}</p>}
        </form>
      ) : (
        entry.purpose && <p>{entry.purpose}</p>
      )}
    </article>
  );
}
export function MailboxAddresses({ box }: { box: Box }) {
  const q = useQuery({
    queryKey: ["addresses", box.id],
    queryFn: async () => z.array(row).parse(await api("mailboxes/" + box.id + "/addresses")),
  });
  return (
    <section className="address-directory" aria-label={box.display_name + " addresses"}>
      <h2>{box.display_name}</h2>
      {q.data ? (
        q.data.map((entry) => <AddressRow key={entry.address} box={box} entry={entry} />)
      ) : (
        <Status error={q.error} />
      )}
      <ReceivingAddresses space={{ mailboxes: [box] }} />
    </section>
  );
}
