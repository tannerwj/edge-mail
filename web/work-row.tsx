import { Link, type LinkOptions } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function WorkRow({
  icon: Icon,
  title,
  recipient,
  stamp,
  mailbox,
  status,
  detail,
  href,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  recipient?: string | null;
  stamp: number | string;
  mailbox?: string;
  status?: string;
  detail?: string | null;
  href?: LinkOptions;
  actions?: ReactNode;
}) {
  const time = new Date(stamp);
  const contents = (
    <>
      <span className="work-icon">
        <Icon size={17} aria-hidden="true" />
      </span>
      <div className="work-main">
        <span className="work-meta">
          <span>{recipient ? "To " + recipient : status || "No recipients yet"}</span>
          <time dateTime={time.toISOString()} title={time.toLocaleString()}>
            {dateTime.format(time)}
          </time>
        </span>
        <strong>{title || "(No subject)"}</strong>
        {(mailbox || (status && recipient) || detail) && (
          <span className="work-details">
            {mailbox && <small title={mailbox}>{mailbox}</small>}
            {status && recipient && <small>{status}</small>}
            {detail && <small>{detail}</small>}
          </span>
        )}
      </div>
      {actions && <div className="work-actions">{actions}</div>}
    </>
  );
  return href ? (
    <Link {...href} className="queue-row">
      {contents}
    </Link>
  ) : (
    <div className="queue-row">{contents}</div>
  );
}
