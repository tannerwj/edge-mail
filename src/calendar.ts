import ICAL from "ical.js";
import { address } from "./address";

type Component = InstanceType<typeof ICAL.Component>;
type Property = InstanceType<typeof ICAL.Property>;
export const calendarLimit = 128 * 1024;
export const answers = { ACCEPTED: "Accept", TENTATIVE: "Tentative", DECLINED: "Decline" } as const;
export type Answer = keyof typeof answers;
const dates = ["dtstart", "dtend", "recurrence-id"];
const text = (entry: Component, key: string, limit = 512) => {
  const value = entry.getFirstPropertyValue(key);
  return typeof value === "string" ? value.slice(0, limit) : "";
};
const param = (p: Property | null, key: string) => {
  const value = p?.getParameter(key);
  return typeof value === "string" ? value.slice(0, 128) : "";
};
export function calendarAddress(value: unknown) {
  if (typeof value !== "string" || !/^mailto:[^<>\s,;:?&#]+$/i.test(value)) return "";
  try {
    return address(value.slice(7)).canonical;
  } catch {
    return "";
  }
}
function calendarDate(p: Property | null) {
  if (!p) return "";
  const value: unknown = p.toJSON()[3];
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ?)?$/.test(value))
    throw Error("Invalid event time");
  const utc = value.length === 10 ? value + "T00:00:00Z" : value.replace(/Z?$/, "Z");
  if (new Date(utc).toISOString().slice(0, 19) !== utc.slice(0, 19))
    throw Error("Invalid event time");
  return value;
}
function namedZone(value: string, zone: string) {
  const utc = Date.parse(value + "Z");
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "medium",
  });
  const offset = (ms: number) => Date.parse(local.format(ms).replace(" ", "T") + "Z") - ms;
  const guess = utc - offset(utc);
  return new Date(utc - offset(guess)).toISOString();
}
function displayTime(p: Property | null, zones: Map<string, Component>) {
  const value = calendarDate(p);
  if (!value) return null;
  if (value.length === 10 || value.endsWith("Z")) return { value, zone: "" };
  const zone = param(p, "tzid");
  if (!zone) return { value, zone };
  try {
    return { value: namedZone(value, zone), zone: "" };
  } catch {
    const definition = zones.get(zone);
    if (!definition) return { value, zone };
    const time = ICAL.Time.fromDateTimeString(value);
    time.zone = new ICAL.Timezone({ component: definition, tzid: zone });
    return { value: time.toJSDate().toISOString(), zone: "" };
  }
}
function boundedCalendar(source: string) {
  // Bound nesting and recurrence work before handing a sender-controlled tree to the parser.
  let depth = 0;
  for (const line of source.split(/\r?\n/)) {
    if (/^BEGIN:/i.test(line) && ++depth > 5) return false;
    if (/^END:/i.test(line) && --depth < 0) return false;
  }
  return depth === 0;
}
export function parseCalendar(source: string) {
  if (source.length > calendarLimit || source.includes("\0")) return null;
  try {
    if (!boundedCalendar(source)) return null;
    const calendar = ICAL.Component.fromString(source);
    const events = calendar.getAllSubcomponents("vevent");
    const zones = calendar.getAllSubcomponents("vtimezone");
    if (calendar.name !== "vcalendar" || !events.length || events.length > 32 || zones.length > 16)
      return null;
    for (const event of events) {
      const uid = event.getAllProperties("uid");
      if (
        uid.length !== 1 ||
        !text(event, "uid") ||
        !/^[^\p{Cc}]{1,512}$/u.test(String(uid[0].getFirstValue()))
      )
        return null;
      if (event.getAllProperties("organizer").length > 1) return null;
      for (const field of dates) calendarDate(event.getFirstProperty(field));
      if (!event.hasProperty("dtstart") && text(calendar, "method").toUpperCase() !== "CANCEL")
        return null;
    }
    const usableZones = zones.filter(
      (zone) =>
        zone.getAllSubcomponents().length <= 8 &&
        zone
          .getAllSubcomponents()
          .every(
            (rule) =>
              rule.getAllProperties("rdate").length <= 40 &&
              (!rule.hasProperty("rrule") ||
                /^RRULE:FREQ=YEARLY(?:;(?:INTERVAL|COUNT|UNTIL|BYDAY|BYMONTH|BYMONTHDAY|BYSETPOS)=[-0-9,A-Z]+)*$/i.test(
                  rule.getFirstProperty("rrule")?.toICALString() || "",
                )),
          ),
    );
    return {
      method: text(calendar, "method").toUpperCase(),
      events,
      zones: new Map(usableZones.map((zone) => [text(zone, "tzid"), zone])),
    };
  } catch {
    return null;
  }
}
type Invite = NonNullable<ReturnType<typeof parseCalendar>>;
export function calendarRevision(invite: Invite, event: Component) {
  const organizer = event.getFirstProperty("organizer");
  const instance = displayTime(event.getFirstProperty("recurrence-id"), invite.zones);
  const recurrence = instance ? JSON.stringify(instance) : "";
  const seq = event.getFirstPropertyValue("sequence");
  return {
    uid: text(event, "uid"),
    organizer: calendarAddress(organizer?.getFirstValue()),
    organizerName: param(organizer, "cn"),
    recurrence,
    sequence: typeof seq === "number" && Number.isSafeInteger(seq) && seq >= 0 ? seq : 0,
    stamp: calendarDate(event.getFirstProperty("dtstamp")),
    cancelled: invite.method === "CANCEL" || text(event, "status").toUpperCase() === "CANCELLED",
  };
}
export function calendarCard(invite: Invite, event: Component) {
  return {
    ...calendarRevision(invite, event),
    title: text(event, "summary") || "Untitled event",
    location: text(event, "location"),
    start: displayTime(event.getFirstProperty("dtstart"), invite.zones),
    end: displayTime(event.getFirstProperty("dtend"), invite.zones),
    rule: event.getFirstProperty("rrule")?.toICALString().slice(6) || "",
  };
}
const envelope = (method?: string) => {
  const cal = new ICAL.Component("vcalendar");
  cal.addPropertyWithValue("prodid", "-//Edge Mail//Calendar//EN");
  cal.addPropertyWithValue("version", "2.0");
  if (method) cal.addPropertyWithValue("method", method);
  return cal;
};
function copy(event: Component, result: Component, fields: string[]) {
  for (const name of fields)
    for (const field of event.getAllProperties(name))
      result.addProperty(new ICAL.Property(structuredClone(field.toJSON())));
}
function copyZones(source: Invite, cal: Component) {
  const used = new Set(
    cal
      .getAllSubcomponents("vevent")
      .flatMap((event) => event.getAllProperties().map((p) => param(p, "tzid"))),
  );
  for (const zone of used) {
    const definition = source.zones.get(zone);
    if (definition) cal.addSubcomponent(new ICAL.Component(structuredClone(definition.toJSON())));
  }
}
export function calendarExport(invite: Invite, selected: Component) {
  const cal = envelope();
  const series = selected.hasProperty("rrule") && !selected.hasProperty("recurrence-id");
  for (const event of series
    ? invite.events.filter((e) => text(e, "uid") === text(selected, "uid"))
    : [selected]) {
    const result = new ICAL.Component("vevent");
    copy(event, result, [
      "uid",
      "dtstamp",
      "dtstart",
      "dtend",
      "duration",
      "summary",
      "description",
      "location",
      "rrule",
      "rdate",
      "exdate",
      "recurrence-id",
      "sequence",
      "status",
    ]);
    cal.addSubcomponent(result);
  }
  copyZones(invite, cal);
  return cal.toString() + "\r\n";
}
export function calendarReply(invite: Invite, event: Component, attendee: string, answer: Answer) {
  const cal = envelope("REPLY");
  const reply = new ICAL.Component("vevent");
  const revision = calendarRevision(invite, event);
  reply.addPropertyWithValue("uid", revision.uid);
  reply.addPropertyWithValue("dtstamp", ICAL.Time.fromJSDate(new Date(), true));
  reply.addPropertyWithValue("sequence", revision.sequence);
  reply.addPropertyWithValue("organizer", "mailto:" + revision.organizer);
  reply.addPropertyWithValue("attendee", "mailto:" + attendee).setParameter("partstat", answer);
  copy(event, reply, ["dtstart", "recurrence-id"]);
  cal.addSubcomponent(reply);
  copyZones(invite, cal);
  return cal.toString() + "\r\n";
}
