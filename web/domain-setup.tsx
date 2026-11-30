import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { Form } from "./settings-form";
import { api, type Workspace } from "./api";
const result = z.object({
  domain: z.string(),
  progress: z.optional(
    z.array(
      z.object({
        address: z.string(),
        route: z.nullable(z.string()),
        inbound: z.nullable(z.string()),
        outbound: z.nullable(z.string()),
        captured: z.nullable(z.string()),
      }),
    ),
  ),
  apex: z.optional(z.boolean()),
  worker: z.optional(z.string()),
  state: z.enum(["declines", "cutover", "cloudflare", "unused"]),
  mx: z.array(z.string()),
  spf: z.array(z.string()),
  dmarc: z.array(z.string()),
});
const instructions = {
  declines:
    "This domain publishes a null MX and explicitly declines mail. Plan the change before enabling delivery.",
  cutover:
    "This domain already has a mail destination. Save the existing DNS and keep the previous provider available before changing MX.",
  cloudflare:
    "Cloudflare already receives this domain’s mail. Check which rules own each address before making changes.",
  unused:
    "Public DNS has no explicit or implicit mail host. Create mailboxes and grants before enabling Email Routing.",
};
export function DomainSetup({
  domains,
  mailboxes,
  expanded = false,
}: {
  domains: { id: string; name: string }[];
  mailboxes: Workspace["managed"];
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(expanded),
    [id, setId] = useState(domains[0]?.id || "");
  const report = useQuery({
    queryKey: ["domain-dns", id],
    enabled: open && !!id,
    queryFn: async () => result.parse(await api("domains/" + id + "/dns")),
    retry: false,
  });
  const client = useQueryClient();
  const standards = useMutation({
    mutationFn: async () =>
      z
        .object({ created: z.number(), addresses: z.array(z.string()) })
        .parse(await api("domains/" + id + "/standard-mailboxes", {})),
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspace"] }),
  });
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Receiving domain setup</summary>
      {domains.length > 1 && (
        <label>
          Receiving domain
          <select
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              standards.reset();
            }}
          >
            {domains.map((d) => (
              <option value={d.id} key={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {expanded && domains[0] && (
        <Form
          title="Create a mailbox"
          fields={[
            { key: "name", label: "Display name" },
            { key: "local", label: "Address before @" + domains[0].name },
          ]}
          submit={({ name, local }) =>
            api("mailboxes", { name, address: local.trim() + "@" + domains[0].name })
          }
        />
      )}
      <p>
        Create postmaster, abuse and DMARC mailboxes for this domain. Existing addresses keep their
        delivery and membership settings.
      </p>
      <button disabled={!id || standards.isPending} onClick={() => standards.mutate()}>
        Create standard mailboxes
      </button>
      {standards.data && (
        <p role="status">
          Created {standards.data.created} standard mailboxes. Checked{" "}
          {standards.data.addresses.join(", ")}.
        </p>
      )}
      {standards.error && <p role="alert">{standards.error.message}</p>}
      {report.isLoading && <p role="status">Checking public DNS…</p>}
      {report.error && <p role="alert">{report.error.message}</p>}
      {report.data && (
        <>
          <h3>Mail delivery for {report.data.domain}</h3>
          {!report.data.dmarc.length && (
            <p role="status">
              No DMARC record was found at this name. Check the parent policy and existing senders
              before enabling Email Sending, which may add a reject policy. Start with a monitoring
              policy using p=none and a rua address for aggregate reports.
            </p>
          )}
          <p>{instructions[report.data.state]}</p>
          <DomainProgress rows={report.data.progress || []} />
          {report.data.worker && ["cloudflare", "unused"].includes(report.data.state) && (
            <RecipientRoute
              key={id}
              domain={report.data.domain}
              worker={report.data.worker}
              mailboxes={mailboxes.filter((b) => b.domain_id === id)}
            />
          )}
          <DnsRecords records={report.data} />
          <DmarcVisibility records={report.data.dmarc} />
          <p>
            Run <code>pnpm domain:check {report.data.domain}</code> from the operator checkout to
            verify the zone, signing selector, routing rules and event subscription.
          </p>
        </>
      )}
      <button type="button" disabled={report.isFetching} onClick={() => void report.refetch()}>
        Refresh DNS
      </button>
    </details>
  );
}

const time = (v: string) => new Date(v).toLocaleString();
function DomainProgress({ rows }: { rows: NonNullable<z.infer<typeof result>["progress"]> }) {
  const [choice, setChoice] = useState("");
  const row = rows.find((b) => b.address === choice) || rows[0];

  return (
    <section aria-label="Delivery setup progress">
      <h3>Delivery checks</h3>
      {rows.length > 1 && (
        <label>
          Check mailbox
          <select value={row.address} onChange={(e) => setChoice(e.target.value)}>
            {rows.map((b) => (
              <option key={b.address}>{b.address}</option>
            ))}
          </select>
        </label>
      )}
      {row && rows.length === 1 && <p>{row.address}</p>}
      <ul className="setup-progress">
        <li>
          Domain added <strong>Complete</strong>
        </li>
        <li>
          Receiving route{" "}
          <strong>
            {row?.route
              ? "Verified " + time(row.route)
              : row?.inbound
                ? "Received mail " + time(row.inbound)
                : "Awaiting verification"}
          </strong>
        </li>
        <li>
          Inbound mail{" "}
          <strong>
            {row?.inbound ? "Received " + time(row.inbound) : "Awaiting test message"}
          </strong>
        </li>
        <li>
          Outbound mail{" "}
          <strong>
            {row?.outbound
              ? "Provider accepted " + time(row.outbound)
              : row?.captured
                ? "Captured locally " + time(row.captured)
                : "Awaiting test send"}
          </strong>
        </li>
      </ul>
    </section>
  );
}
function RecipientRoute({
  domain,
  worker,
  mailboxes,
}: {
  domain: string;
  worker: string;
  mailboxes: Workspace["managed"];
}) {
  const [selected, setSelected] = useState("");
  const address = mailboxes.find((b) => b.address === selected)?.address || mailboxes[0]?.address;
  if (!address) return <p>Create a mailbox to see its receiving route.</p>;
  const argument = "'" + address.replaceAll("'", "'\\''") + "'";
  return (
    <>
      <label>
        Address to connect
        <select value={address} onChange={(e) => setSelected(e.target.value)}>
          {mailboxes.map((b) => (
            <option key={b.id}>{b.address}</option>
          ))}
        </select>
      </label>
      <p>Preview routing for this address from your installation checkout.</p>
      <code>
        pnpm domain:connect --check {domain} {worker} --only {argument}
      </code>
      <p>
        Review the DNS and rule changes, then replace <code>--check</code> with <code>--apply</code>{" "}
        to connect it.
      </p>
    </>
  );
}

function DnsRecords({ records }: { records: z.infer<typeof result> }) {
  return (
    <section className="dns-records" aria-labelledby="dns-record-heading">
      <h3 id="dns-record-heading">Published DNS records</h3>
      <dl>
        {(["mx", "spf", "dmarc"] as const).map((key) => (
          <div key={key}>
            <dt>
              {key.toUpperCase()}{" "}
              <span data-found={!!records[key].length}>
                {records[key].length ? "Found" : "Missing"}
              </span>
            </dt>
            <dd>
              {records[key].length
                ? records[key].map((value) => <code key={value}>{value}</code>)
                : "None published at this name"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function DmarcVisibility({ records }: { records: string[] }) {
  const policy =
    records.length === 1
      ? records[0]
          .match(/(?:^|;)\s*p\s*=\s*(none|quarantine|reject)\s*(?:;|$)/i)?.[1]
          ?.toLowerCase()
      : undefined;
  const reporting = records.length === 1 && /(?:^|;)\s*rua\s*=\s*[^;\s]/i.test(records[0]);
  return (
    <section aria-label="DMARC reporting">
      <h3>DMARC reporting</h3>
      {records.length > 1 ? (
        <p>Multiple DMARC records were found at this name.</p>
      ) : (
        <>
          {policy && (
            <p>
              Published policy <code>p={policy}</code>
              {policy === "none" && " · Monitoring only"}
            </p>
          )}
          <p>
            {reporting
              ? "An aggregate report destination is published."
              : "No aggregate report destination (rua) is published at this name."}
          </p>
        </>
      )}
      <Link to="/settings/$section" params={{ section: "operations" }} hash="dmarc-reports">
        DMARC aggregate reports
      </Link>
    </section>
  );
}
