import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ContactRound, Globe, Inbox } from "lucide-react";
import type { Workspace } from "./api";
import { destination } from "./navigation";

export function MailboxDirectory({ space }: { space: Workspace }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const accessible = new Map(space.mailboxes.map((box) => [box.id, box]));
  const managed = new Map(space.managed.map((box) => [box.id, box]));
  const boxes = [...new Map([...managed, ...accessible]).values()];
  if (!boxes.length) return null;
  const matches = boxes.filter((box) =>
    [box.display_name, box.address, ...(box.aliases ?? [])].some((value) =>
      value.toLowerCase().includes(term),
    ),
  );
  return (
    <section className="mailbox-directory" aria-labelledby="mailbox-directory-heading">
      <header>
        <h3 id="mailbox-directory-heading" className="compose-message-label">
          Mailbox directory
        </h3>
        <input
          type="search"
          aria-label="Search mailbox directory"
          placeholder="Find a mailbox or alias"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </header>
      {matches.length ? (
        <ul>
          {matches.map((box) => (
            <li key={box.id}>
              <Inbox size={18} aria-hidden="true" />
              <div>
                <strong>{box.display_name}</strong>
                <small>{box.address}</small>
                {term &&
                  box.aliases
                    ?.filter((alias) => alias.toLowerCase().includes(term))
                    .slice(0, 3)
                    .map((alias) => <small key={alias}>{alias}</small>)}
              </div>
              <div className="directory-actions">
                {accessible.has(box.id) && (
                  <Link
                    {...destination({ box: box.id, folder: "addresses" })}
                    state={{ addressesBehind: { view: "settings", section: "mailboxes" } }}
                    className="address-link"
                    aria-label="Addresses"
                    title="Addresses"
                  >
                    <ContactRound size={17} />
                  </Link>
                )}
                {space.domains.some((domain) => domain.id === box.domain_id) && (
                  <Link
                    to="/domains/$domain/setup"
                    params={{ domain: box.domain_id }}
                    aria-label="Domain setup"
                    title="Domain setup"
                  >
                    <Globe size={17} />
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">No matching mailboxes.</p>
      )}
    </section>
  );
}
