import { ulid } from "ulid";
import {
  answers,
  calendarAddress,
  calendarCard,
  calendarExport,
  calendarReply,
  parseCalendar,
  type Answer,
} from "../calendar";
import { type Bindings, Problem } from "../env";
import { writable, type User } from "./access";
import { calendarPreview } from "./attachments";
import { calendarKeys, latestInvite, rememberCalendar, rsvpCurrent } from "./calendar-index";
import { senders } from "./identities";
import { provider } from "./outbox";

type AnswerState = { state: string; answer: Answer; parent: string };
const lastAnswer = `SELECT state,parent,json_extract(letter,'$.rsvp.answer') AS answer FROM outbox
 WHERE mailbox_id=? AND json_extract(letter,'$.rsvp.event')=?
 AND state NOT IN ('failed','cancelled') ORDER BY created_at DESC,id DESC LIMIT 1`;
const isAnswer = (value: unknown): value is Answer =>
  typeof value === "string" && Object.hasOwn(answers, value);
type InviteEvent = NonNullable<ReturnType<typeof parseCalendar>>["events"][number];
function inviteAttendee(event: InviteEvent, identities: { from: string }[]) {
  const attendees = new Map(
    event
      .getAllProperties("attendee")
      .map((entry) => [calendarAddress(entry.getFirstValue()), entry]),
  );
  const from = identities.find((identity) => attendees.has(identity.from))?.from || "";
  const status = attendees.get(from)?.getParameter("partstat");
  return { from, initial: isAnswer(status) ? status : "" };
}
type StoredRevision = { message_id: string; cancelled: number };
function isCancelled(own: StoredRevision | null, series: StoredRevision | null, active: boolean) {
  return !!(own?.cancelled || (!active && series?.cancelled));
}
async function calendarState(
  env: Bindings,
  box: string,
  id: string,
  recurrence: string,
  key: ReturnType<typeof calendarKeys>,
) {
  if (!key) return { own: null, series: null, active: null, last: null };
  const [own, series, active, last] = await Promise.all([
    env.DB.prepare(latestInvite).bind(box, key.event).first<StoredRevision>(),
    recurrence ? env.DB.prepare(latestInvite).bind(box, key.series).first<StoredRevision>() : null,
    env.DB.prepare(
      `SELECT 1 FROM (SELECT ? AS mailbox_id,? AS parent,? AS letter) AS outbox WHERE ${rsvpCurrent}`,
    )
      .bind(box, id, JSON.stringify({ rsvp: key }))
      .first(),
    env.DB.prepare(lastAnswer).bind(box, key.event).first<AnswerState>(),
  ]);
  return { own, series, active, last };
}
async function invitation(env: Bindings, user: User, box: string, id: string, part: string | null) {
  const { calendar } = await calendarPreview(env, user.id, box, id, part);
  const source = parseCalendar(calendar);
  if (!source) return null;
  const row = await env.DB.prepare(`SELECT m.sender,b.address FROM messages m JOIN mailboxes b
   ON b.id=m.mailbox_id WHERE b.id=? AND m.id=?`)
    .bind(box, id)
    .first<{ sender: string; address: string }>();
  if (!row) return null;
  try {
    const cards = source.events.map((event) => calendarCard(source, event));
    const remembered = ["REQUEST", "CANCEL"].includes(source.method)
      ? cards.flatMap((card) => rememberCalendar(env.DB, box, id, row.sender, card))
      : [];
    if (remembered.length) await env.DB.batch(remembered);
    const identities = source.method === "REQUEST" ? await senders(env, box, row.address) : [];
    const entries = await Promise.all(
      cards.map(async (card, index) => {
        const event = source.events[index];
        const key = calendarKeys(card, row.sender);
        const { from, initial } = inviteAttendee(event, identities);
        const { own, series, active, last } = await calendarState(
          env,
          box,
          id,
          card.recurrence,
          key,
        );
        const cancelled = card.cancelled || isCancelled(own, series, !!active);
        return {
          ...card,
          event,
          key,
          index,
          from,
          cancelled,
          updated: !cancelled && !!own && own.message_id !== id,
          answer: (last?.parent === id && last.answer) || initial,
          delivery: (last && (last.parent === id || last.state !== "sent") && last.state) || "",
          canRespond: !!(from && active && !cancelled && source.method === "REQUEST"),
        };
      }),
    );
    return { source, entries, address: row.address };
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) return null;
    throw error;
  }
}

export async function calendarInvites(
  env: Bindings,
  user: User,
  box: string,
  id: string,
  url: URL,
) {
  const result = await invitation(env, user, box, id, url.searchParams.get("part"));
  if (!result) return { events: [] };
  const selection = url.searchParams.get("export");
  if (selection !== null) {
    const selected = result.entries.find((entry) => String(entry.index) === selection);
    if (!selected || selected.cancelled || selected.updated)
      throw new Problem(404, "Calendar event unavailable");
    return { calendar: calendarExport(result.source, selected.event) };
  }
  return {
    events: result.entries.map(
      ({
        index,
        title,
        location,
        start,
        end,
        rule,
        organizer,
        organizerName,
        cancelled,
        updated,
        recurrence,
        canRespond,
        answer,
        delivery,
      }) => ({
        index,
        title,
        location,
        start,
        end,
        rule,
        organizer,
        organizerName,
        cancelled,
        updated,
        occurrence: !!recurrence,
        canRespond,
        answer,
        delivery,
      }),
    ),
  };
}
export async function rsvp(
  env: Bindings,
  user: User,
  box: string,
  id: string,
  data: Record<string, unknown>,
) {
  if (
    !isAnswer(data.answer) ||
    typeof data.part !== "number" ||
    !Number.isSafeInteger(data.part) ||
    !Number.isSafeInteger(data.index)
  )
    throw new Problem(400, "Choose an invitation and RSVP response");
  if (!(await env.DB.prepare(writable).bind(user.id, box).first()))
    throw new Problem(403, "Mailbox editor required");
  const result = await invitation(env, user, box, id, String(data.part));
  const item = result?.entries.find((event) => event.index === data.index);
  if (!result || !item?.key || !item.canRespond)
    throw new Problem(409, "This invitation can no longer accept a reply");
  const answer = data.answer;
  const mode = provider(env);
  const key = ulid();
  const now = Date.now();
  const labels = { ACCEPTED: "Accepted", TENTATIVE: "Tentative", DECLINED: "Declined" };
  const subject = labels[answer] + ": " + item.title.replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, 250);
  const letter = JSON.stringify({
    to: [item.organizer],
    cc: [],
    bcc: [],
    subject,
    body: subject,
    itip: calendarReply(result.source, item.event, item.from, answer),
    rsvp: { ...item.key, answer },
  });
  const saved = await env.DB.prepare(`INSERT INTO outbox
   (id,mailbox_id,actor,provider,from_addr,reply_addr,letter,parent,units,state,due_ms,created_at)
   SELECT ?,outbox.mailbox_id,?,?,?,?,outbox.letter,outbox.parent,1,'held',?,? FROM
   (SELECT ? AS mailbox_id,? AS parent,? AS letter) AS outbox
   WHERE EXISTS(${writable}) AND ${rsvpCurrent} AND NOT EXISTS(
    SELECT 1 FROM (${lastAnswer}) previous WHERE previous.state!='sent' OR (previous.parent=outbox.parent AND previous.answer=?)
   ) RETURNING id`)
    .bind(
      key,
      user.id,
      mode,
      item.from,
      result.address.toLowerCase(),
      now,
      new Date(now).toISOString(),
      box,
      id,
      letter,
      user.id,
      box,
      box,
      item.key.event,
      answer,
    )
    .first();
  if (!saved) {
    const last = await env.DB.prepare(lastAnswer).bind(box, item.key.event).first<AnswerState>();
    if (last?.parent === id && last.answer === answer)
      return { state: last.state, answer: last.answer };
    throw new Problem(409, "The invitation changed or another response is still pending");
  }
  await env.OUTBOX_CLOCK.getByName(key)
    .schedule(key, now)
    .catch(() => console.warn('{"event":"outbox_alarm_deferred"}'));
  return { state: "held", answer };
}
