import { CalendarDays } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { useState } from "react";
import { api } from "./api";

const time = z.nullable(z.object({ value: z.string(), zone: z.string() }));
const answer = z.enum(["ACCEPTED", "TENTATIVE", "DECLINED"]);
const card = z.object({
  index: z.number(),
  title: z.string(),
  start: time,
  end: time,
  location: z.string(),
  organizer: z.string(),
  organizerName: z.string(),
  rule: z.string(),
  occurrence: z.boolean(),
  cancelled: z.boolean(),
  updated: z.boolean(),
  canRespond: z.boolean(),
  answer: z.union([answer, z.literal("")]),
  delivery: z.string(),
});
const response = z.object({ events: z.array(card) });
const labels = { ACCEPTED: "Accept", TENTATIVE: "Tentative", DECLINED: "Decline" } as const;
const state = { ACCEPTED: "Accepted", TENTATIVE: "Tentative", DECLINED: "Declined" } as const;
const pending = (status: string) => ["held", "claimed", "deferred"].includes(status);

function formatDate(value: NonNullable<z.infer<typeof time>>) {
  const allDay = value.value.length === 10;
  const date = new Date(value.value);
  const floating = value.value.length === 19;
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(!allDay ? { timeStyle: "short" } : { timeZone: "UTC" }),
    ...(floating && value.zone ? { timeZone: "UTC" } : {}),
  });
  const instant = floating && value.zone ? new Date(value.value + "Z") : date;
  return format.format(instant) + (allDay ? " (all day)" : value.zone ? " " + value.zone : "");
}
const units: Record<string, string> = {
  DAILY: "day",
  WEEKLY: "week",
  MONTHLY: "month",
  YEARLY: "year",
  HOURLY: "hour",
  MINUTELY: "minute",
  SECONDLY: "second",
};
const days: Record<string, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};
const ordinals: Record<string, string> = {
  "1": "first",
  "2": "second",
  "3": "third",
  "4": "fourth",
  "5": "fifth",
  "-1": "last",
  "-2": "second-to-last",
  "-3": "third-to-last",
};
function ruleSummary(value: string) {
  const rule = new URLSearchParams(value.replaceAll(";", "&"));
  const unit = units[rule.get("FREQ") || ""];
  if (!unit) return "Recurring event";
  const interval = Number(rule.get("INTERVAL") || 1);
  const week = rule
    .get("BYDAY")
    ?.split(",")
    .map((entry) => {
      const number = entry.slice(0, -2);
      return (number ? (ordinals[number] || number) + " " : "") + (days[entry.slice(-2)] || entry);
    });
  const positions = rule
    .get("BYSETPOS")
    ?.split(",")
    .map((position) => ordinals[position] || position);
  const monthDay = rule.get("BYMONTHDAY"),
    count = rule.get("COUNT"),
    until = rule.get("UNTIL");
  const months = rule
    .get("BYMONTH")
    ?.split(",")
    .map((month) => {
      const index = Number(month);
      return index >= 1 && index <= 12
        ? new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(
            Date.UTC(2024, index - 1, 1),
          )
        : month;
    });
  return (
    "Repeats every " +
    (interval > 1 ? interval + " " + unit + "s" : unit) +
    (positions?.length && week?.length
      ? " on the " + positions.join(", ") + " matching day (" + week.join(", ") + ")"
      : week?.length
        ? " on " + week.join(", ")
        : "") +
    (monthDay ? " on day " + monthDay : "") +
    (months?.length ? " in " + months.join(", ") : "") +
    (count
      ? " for " + count + " occurrences"
      : until
        ? " until " + until.slice(0, 8).replace(/^(....)(..)(..)$/, "$1-$2-$3")
        : "")
  );
}
function inclusiveEnd(start: z.infer<typeof time>, end: z.infer<typeof time>) {
  if (!end || start?.value.length !== 10 || end.value.length !== 10) return end;
  const prior = new Date(Date.parse(end.value) - 86400000).toISOString().slice(0, 10);
  return prior <= start.value ? null : { value: prior, zone: "" };
}
function InviteDetails({ event }: { event: z.infer<typeof card> }) {
  const end = inclusiveEnd(event.start, event.end);
  return (
    <>
      <dl>
        {event.start && (
          <>
            <dt>When</dt>
            <dd>
              <time dateTime={event.start.value}>{formatDate(event.start)}</time>
              {end && (
                <>
                  {" "}
                  – <time dateTime={end.value}>{formatDate(end)}</time>
                </>
              )}
            </dd>
          </>
        )}
        {event.location && (
          <>
            <dt>Where</dt>
            <dd>{event.location}</dd>
          </>
        )}
        {event.organizer && (
          <>
            <dt>Organizer</dt>
            <dd>
              {event.organizerName ? event.organizerName + " · " : ""}
              {event.organizer}
            </dd>
          </>
        )}
      </dl>
      {event.occurrence ? (
        <small>This occurrence only</small>
      ) : (
        event.rule && <small>{ruleSummary(event.rule)}</small>
      )}
    </>
  );
}
function EventCard({
  event,
  path,
  part,
  edit,
  queryKey,
}: {
  event: z.infer<typeof card>;
  path: string;
  part: number;
  edit: boolean;
  queryKey: readonly unknown[];
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: (choice: z.infer<typeof answer>) =>
      api(path, { part, index: event.index, answer: choice }),
    onSuccess: () => cache.invalidateQueries({ queryKey }),
  });
  async function save() {
    setError("");
    try {
      const { calendar } = z
        .object({ calendar: z.string() })
        .parse(
          await api(
            path + "?" + new URLSearchParams({ part: String(part), export: String(event.index) }),
          ),
        );
      const url = URL.createObjectURL(
        new Blob([calendar], { type: "text/calendar;charset=UTF-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "event.ics";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Could not download the calendar event.");
    }
  }
  const decision = event.answer && state[event.answer];
  return (
    <article className="invite-card" aria-label="Calendar invitation">
      <div className="invite-title">
        <CalendarDays size={18} aria-hidden="true" />
        <h3>{event.title}</h3>
      </div>
      <InviteDetails event={event} />
      <div className="invite-actions">
        <strong role="status">
          {event.cancelled
            ? "Cancelled"
            : event.updated
              ? "Invitation updated"
              : event.delivery === "uncertain"
                ? "Delivery unconfirmed"
                : pending(event.delivery)
                  ? "Response queued"
                  : decision || "Awaiting response"}
        </strong>
        {edit && event.canRespond && (
          <div className="invite-choices">
            {Object.entries(labels).map(([choice, label]) => (
              <button
                className="quiet"
                type="button"
                key={choice}
                aria-pressed={event.answer === choice}
                disabled={
                  send.isPending || pending(event.delivery) || event.delivery === "uncertain"
                }
                onClick={() => send.mutate(answer.parse(choice))}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!event.cancelled && !event.updated && (
          <button className="quiet" type="button" onClick={() => void save()}>
            Add to calendar (.ics)
          </button>
        )}
      </div>
      {(error || send.error) && <p role="alert">{error || send.error?.message}</p>}
    </article>
  );
}
export default function Calendar({
  box,
  id,
  part,
  edit,
}: {
  box: string;
  id: string;
  part: number;
  edit: boolean;
}) {
  const path = "mailboxes/" + box + "/calendar/" + id;
  const queryKey = ["calendar", box, id, part] as const;
  const q = useQuery({
    queryKey,
    queryFn: async () => response.parse(await api(path + "?part=" + part)),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.events.some((event) => pending(event.delivery)) ? 1200 : false,
  });
  return (
    q.data?.events.map((event) => (
      <EventCard
        key={event.index}
        event={event}
        path={path}
        part={part}
        edit={edit}
        queryKey={queryKey}
      />
    )) || null
  );
}
