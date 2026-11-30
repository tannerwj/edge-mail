import type { ReactNode } from "react";

export type Group = { id: string; title: string; content: ReactNode };

export function SettingGroups({ groups }: { groups: Group[] }) {
  return (
    <div className="setting-groups">
      {groups.length > 1 && (
        <nav aria-label="On this page" className="setting-jumps">
          {groups.map(({ id, title }) => (
            <a key={id} href={"#" + id}>
              {title}
            </a>
          ))}
        </nav>
      )}
      {groups.map(({ id, title, content }) => (
        <section key={id} id={id} aria-label={title} tabIndex={-1} className="setting-group">
          <h2>{title}</h2>
          <div className="settings-controls">{content}</div>
        </section>
      ))}
    </div>
  );
}
