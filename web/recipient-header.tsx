import { Link } from "@tanstack/react-router";
import { combinedSearchRoutes } from "./navigation";
import { ChevronDown } from "lucide-react";
import { formatDate, SenderAvatar } from "./mail-display";
import type { detailSchema } from "./api";
export function messagePerson(m: {
  folder: string;
  sender: string;
  recipients?: string | null;
  cc?: string | null;
}) {
  return m.folder === "sent"
    ? "To " + ((m.recipients || m.cc)?.split("\n").join(", ") || "undisclosed recipients")
    : m.sender || "Unknown sender";
}
export function RecipientHeader({ m }: { m: ReturnType<typeof detailSchema.parse> }) {
  const name = m.conversation.find((row) => row.id === m.id)?.sender_name;
  const people = (
    m.folder === "sent" ? [m.recipients, m.cc].filter(Boolean).join("\n") : m.sender
  ).split("\n");
  return (
    <div className="byline">
      <SenderAvatar sender={m.sender} />
      <div className="sender-info">
        <strong>{name || m.sender || "Unknown sender"}</strong>
        {name && <small className="sender-address"> &lt;{m.sender}&gt;</small>}
        <details className="recipient-details">
          <summary>
            <span>To {m.recipients?.split("\n").join(", ") || "undisclosed recipients"}</span>{" "}
            <ChevronDown size={12} />
          </summary>
          <dl>
            <dt>From</dt>
            <dd>{m.sender}</dd>
            <dt>To</dt>
            <dd>{m.recipients?.split("\n").join(", ") || "Undisclosed"}</dd>
            {m.cc && (
              <>
                <dt>Cc</dt>
                <dd>{m.cc.split("\n").join(", ")}</dd>
              </>
            )}
          </dl>
          {[...new Set(people)]
            .filter((person) => /^[^\s<>,;"@]+@[^\s<>,;"@]+$/u.test(person))
            .map((person) => (
              <Link
                key={person}
                to={combinedSearchRoutes[0]}
                params={{ term: "~with:" + person }}
                aria-label={"Mail with " + person}
              >
                {people.length === 1 ? "Mail with this person" : "Mail with " + person}
              </Link>
            ))}
        </details>
      </div>
      <time
        className="message-date"
        dateTime={m.received_at}
        title={new Date(m.received_at).toLocaleString()}
      >
        {formatDate(m.received_at)}
      </time>
    </div>
  );
}
