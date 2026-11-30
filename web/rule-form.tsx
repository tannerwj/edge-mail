import { useState } from "react";
import * as z from "zod/mini";
import { api } from "./api";
import { RuleActionFields } from "./rule-action-fields";
import type { Destination } from "./destinations";

const preview = z.object({
  scanned: z.number(),
  matches: z.array(z.object({ subject: z.string() })),
});
function windowDate(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" && value ? new Date(value).toISOString() : undefined;
}
const filingActions = [
  ["mark_read", "Mark read"],
  ["star", "Star"],
  ["never_spam", "Never send to Spam"],
] as const;

function buildActions(action: string, data: FormData) {
  if (action === "request_draft") return [{ kind: "label", value: "Agent reply requested" }];
  if (["agent_notify", "notify", "webhook"].includes(action))
    return [{ kind: action, target: data.get("target") }];
  if (action === "snooze") return [{ kind: "snooze", minutes: Number(data.get("minutes")) }];
  if (action === "auto_reply")
    return [
      {
        kind: action,
        text: data.get("template"),
        days: Number(data.get("interval")),
        starts_at: windowDate(data, "starts_at"),
        ends_at: windowDate(data, "ends_at"),
      },
    ];
  if (action === "forward")
    return [
      ...(data.get("alsoLabel") ? [{ kind: "label", value: data.get("alsoLabel") }] : []),
      {
        kind: "forward",
        mode: data.get("mode"),
        destination: data.get("destination"),
        ...(data.get("replyThrough") ? { reply_through: true } : {}),
      },
    ];
  return [
    action === "label" ? { kind: action, value: data.get("label") } : { kind: action },
    ...data.getAll("alsoFile").map((kind) => ({ kind })),
    ...(data.get("alsoFolder") ? [{ kind: data.get("alsoFolder") }] : []),
  ];
}
function MatchFields({ index }: { index: number }) {
  return (
    <fieldset>
      <legend>Condition {index + 1}</legend>
      <label>
        Match on
        <select name={"field" + index}>
          <option value="from">Sender address</option>
          <option value="sender_domain">Sender domain</option>
          <option value="subject">Subject</option>
          <option value="body">Message text</option>
          <option value="delivered_to">Delivered to</option>
        </select>
      </label>
      <label>
        Comparison
        <select name={"op" + index}>
          <option value="equals">Equals</option>
          <option value="contains">Contains</option>
          <option value="starts_with">Starts with</option>
          <option value="ends_with">Ends with</option>
          <option value="glob">Wildcard</option>
          <option value="matches">Regular expression</option>
        </select>
      </label>
      <label>
        Match value
        <input name={"value" + index} maxLength={256} required />
      </label>
    </fieldset>
  );
}
function Conditions({
  count,
  setConditions,
}: {
  count: number;
  setConditions: (count: number) => void;
}) {
  return (
    <>
      {count > 1 && (
        <label>
          Match conditions
          <select name="matchMode">
            <option value="all">All conditions</option>
            <option value="any">Any condition</option>
          </select>
        </label>
      )}
      {Array.from({ length: count }, (_, index) => (
        <MatchFields key={index} index={index} />
      ))}
      {count > 0 && (
        <div>
          {count < 5 && (
            <button className="quiet" type="button" onClick={() => setConditions(count + 1)}>
              Add condition
            </button>
          )}
          {count > 1 && (
            <button className="quiet" type="button" onClick={() => setConditions(count - 1)}>
              Remove last condition
            </button>
          )}
        </div>
      )}
    </>
  );
}
function ruleDocument(data: FormData, action: string, count: number) {
  const clauses = Array.from({ length: count }, (_, i) => ({
    field: data.get("field" + i),
    op: data.get("op" + i),
    value: data.get("value" + i),
  }));
  return {
    name: data.get("name"),
    order: 100,
    enabled: true,
    stop: data.has("stop"),
    condition:
      count === 0
        ? { field: "direction", op: "equals", value: "inbound" }
        : count === 1
          ? clauses[0]
          : data.get("matchMode") === "any"
            ? { any: clauses }
            : { all: clauses },
    actions: buildActions(action, data),
  };
}
function FilingActions({ action, canTrust }: { action: string; canTrust: boolean }) {
  if (!["label", "archive", "mark_read", "star", "trash", "never_spam"].includes(action))
    return null;
  return (
    <fieldset key={action}>
      <legend>Also do</legend>
      {action !== "archive" && action !== "trash" && (
        <label>
          Move to
          <select name="alsoFolder">
            <option value="">Keep current folder</option>
            <option value="archive">Skip Inbox (archive)</option>
            <option value="trash">Trash</option>
          </select>
        </label>
      )}
      {filingActions
        .filter(([kind]) => kind !== action && (kind !== "never_spam" || canTrust))
        .map(([kind, label]) => (
          <label key={kind}>
            <input type="checkbox" name="alsoFile" value={kind} /> {label}
          </label>
        ))}
    </fieldset>
  );
}

export function RuleForm({
  canNotify,
  path,
  destinations,
  refresh,
}: {
  canNotify: boolean;
  path: string;
  destinations: Destination[];
  refresh: () => void;
}) {
  const [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false),
    [action, setAction] = useState(location.hash === "#vacation-reply" ? "auto_reply" : "label");
  const [conditions, setConditions] = useState(1);
  const [allArrivals, setAllArrivals] = useState(true);
  const count = action === "auto_reply" && allArrivals ? 0 : conditions;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const dry = !(
      event.nativeEvent instanceof SubmitEvent &&
      event.nativeEvent.submitter?.getAttribute("value") === "save"
    );
    setBusy(true);
    try {
      const document = ruleDocument(data, action, count);
      const result = await api(path, { document, scope: "mailbox", revision: 0, dry_run: dry });
      if (dry) {
        const p = preview.parse(result);
        setFeedback(
          `Matched ${p.matches.length} of ${p.scanned} recent messages. ${p.matches.map((m) => m.subject).join(" · ")}`,
        );
      } else {
        setFeedback("Rule saved.");
        form.reset();
        setAction("label");
        setConditions(1);
        setAllArrivals(true);
        refresh();
      }
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Rule could not be saved");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <label>
        Rule name
        <input name="name" maxLength={80} required />
      </label>
      <label>
        When matched
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="label">Add label</option>
          <option value="request_draft">Request draft from an external agent</option>
          <option value="snooze">Snooze message</option>
          {canNotify && (
            <>
              <option value="notify">Notify a mailbox member</option>
              <option value="webhook">Send a signed webhook</option>
              <option value="agent_notify">Notify a connected agent</option>
            </>
          )}
          <option value="archive">Archive</option>
          {canNotify && <option value="auto_reply">Vacation reply</option>}
          {canNotify && <option value="never_spam">Never send to Spam</option>}
          <option value="mark_read">Mark read</option>
          <option value="star">Star</option>
          <option value="spam">Move to Spam</option>
          <option value="trash">Move to Trash</option>
          {!!destinations.length && <option value="forward">Forward</option>}
        </select>
      </label>
      {action === "auto_reply" && (
        <label>
          <input
            type="checkbox"
            checked={allArrivals}
            onChange={(e) => setAllArrivals(e.target.checked)}
          />{" "}
          Reply to eligible incoming mail
        </label>
      )}
      <Conditions count={count} setConditions={setConditions} />
      <FilingActions action={action} canTrust={canNotify} />
      <RuleActionFields {...{ action, canNotify, destinations, path }} />
      <label>
        <input type="checkbox" name="stop" /> Stop after this rule
      </label>
      <div>
        <button disabled={busy} value="preview">
          Preview recent matches
        </button>{" "}
        <button disabled={busy} value="save">
          Save rule
        </button>
      </div>
      <output aria-live="polite">{feedback}</output>
    </form>
  );
}
