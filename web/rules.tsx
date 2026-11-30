import { NewsletterRule } from "./newsletter-rule";
import { RuleForm } from "./rule-form";
import { useDestinations, DestinationSettings } from "./destinations";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api, type Box } from "./api";

const entry = z.object({
  rule_id: z.string(),
  revision: z.number(),
  scope: z.string(),
  authorized: z.number(),
  document: z.object({ name: z.string(), enabled: z.boolean() }),
});

function RuleVersions({
  path,
  revision,
  enabled,
  refresh,
}: {
  path: string;
  revision: number;
  enabled: boolean;
  refresh: () => void;
}) {
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const result = useQuery({
    queryKey: ["rule-versions", path, revision],
    queryFn: async () =>
      z
        .object({
          versions: z.array(z.object({ revision: z.number() })),
          runs: z.array(z.object({ message_id: z.string(), at: z.string() })),
          forwards: z.array(
            z.object({
              id: z.string(),
              mode: z.string(),
              state: z.string(),
              reason: z.nullable(z.string()),
              at: z.number(),
            }),
          ),
        })
        .parse(await api(path)),
  });
  async function update(data: object) {
    setBusy(true);
    try {
      await api(path, { revision, ...data });
      setStatus("Saved");
      refresh();
      await result.refetch();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }
  if (result.error) return <p role="alert">{result.error.message}</p>;
  return (
    <div>
      <button disabled={busy} onClick={() => void update({ enabled: !enabled })}>
        {enabled ? "Disable rule" : "Enable rule"}
      </button>
      <button disabled={busy || !enabled} onClick={() => void update({ action: "apply_existing" })}>
        Apply to recent matches
      </button>
      {result.data?.versions
        .filter((v) => v.revision < revision)
        .map((v) => (
          <button
            key={v.revision}
            disabled={busy}
            onClick={() => void update({ restore: v.revision })}
          >
            Restore version {v.revision}
          </button>
        ))}
      <p>{result.data?.runs.length ?? 0} recent matches recorded</p>
      {!!result.data?.forwards.length && (
        <ul>
          {result.data.forwards.map((a) => (
            <li key={a.id}>
              {new Date(a.at).toLocaleString()} · {a.mode} · {a.state}
              {a.reason ? " · " + a.reason : ""}
            </li>
          ))}
        </ul>
      )}
      <output>{status}</output>
    </div>
  );
}
export function Rules({ mailboxes }: { mailboxes: Box[] }) {
  const [box, setBox] = useState(mailboxes[0]?.id || ""),
    [open, setOpen] = useState(false),
    [selected, setSelected] = useState("");
  const path = "mailboxes/" + box + "/rules";
  const q = useQuery({
    queryKey: ["rules", box],
    enabled: open && !!box,
    queryFn: async () => z.array(entry).parse(await api(path)),
  });
  const refresh = () => void q.refetch();
  const canForward = Boolean(mailboxes.find((b) => b.id === box)?.can_forward);
  const destinations = useDestinations(box, open && canForward);
  if (!mailboxes.length) return null;
  return (
    <details
      id="vacation-reply"
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary>Mail rules</summary>
      <label>
        Rules for mailbox
        <select
          value={box}
          onChange={(e) => {
            setBox(e.target.value);
            setSelected("");
          }}
        >
          {mailboxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.address}
            </option>
          ))}
        </select>
      </label>
      {canForward && (
        <DestinationSettings
          box={box}
          entries={destinations.data || []}
          refresh={() => void destinations.refetch()}
        />
      )}
      {destinations.error && <p role="alert">{destinations.error.message}</p>}
      {q.error && <p role="alert">{q.error.message}</p>}
      {!!mailboxes.find((b) => b.id === box)?.can_edit && q.data && (
        <NewsletterRule
          key={"newsletter:" + box}
          path={path}
          refresh={refresh}
          configured={q.data.some(
            (rule) => rule.scope === "mailbox" && rule.document.name === "Label newsletters",
          )}
        />
      )}
      <ul>
        {q.data?.map((r) => (
          <li key={r.rule_id}>
            {r.document.name} · {r.scope} · version {r.revision}
            {!r.document.enabled || !r.authorized ? " · inactive" : ""}
            {!!mailboxes.find((b) => b.id === box)?.can_edit && r.scope === "mailbox" && (
              <button onClick={() => setSelected(selected === r.rule_id ? "" : r.rule_id)}>
                Manage {r.document.name}
              </button>
            )}
            {selected === r.rule_id && (
              <RuleVersions
                path={path + "/" + r.rule_id}
                revision={r.revision}
                enabled={r.document.enabled}
                refresh={refresh}
              />
            )}
          </li>
        ))}
      </ul>
      {!!mailboxes.find((b) => b.id === box)?.can_edit && (
        <RuleForm
          canNotify={canForward}
          key={box}
          path={path}
          destinations={(destinations.data || []).filter((d) => !!d.verified_at && !d.disabled)}
          refresh={refresh}
        />
      )}
    </details>
  );
}
