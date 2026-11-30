import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useListWidth } from "./pane-divider";

export function MailListHeader({
  title,
  caption,
  children,
}: {
  title: string;
  caption?: string;
  children?: ReactNode;
}) {
  return (
    <header>
      <div>
        {caption && <small>{caption}</small>}
        <h1>{title}</h1>
      </div>
      {children && <div className="list-toolbar">{children}</div>}
    </header>
  );
}

export function MailFolder({
  title,
  mailbox,
  refresh,
  filter,
  children,
}: {
  title: string;
  mailbox: string;
  refresh: () => void;
  filter?: ReactNode;
  children: ReactNode;
}) {
  const pane = useListWidth();
  return (
    <div className="panes" data-list-width={pane.width}>
      <section className="list mail-folder" id="mail-conversations">
        <MailListHeader title={title} caption={mailbox}>
          <button className="quiet" onClick={refresh} aria-label={"Refresh " + title.toLowerCase()}>
            <RefreshCw size={15} />
          </button>
        </MailListHeader>
        {filter}
        <div className="conversation-scroll queue-list" aria-label={title + " messages"}>
          {children}
        </div>
      </section>
      {pane.divider}
      <section className="reader" />
    </div>
  );
}
