import { ChevronRight, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { settingSections } from "./settings-sections";
import { SettingGroups } from "./settings-group";
import { SettingsBreadcrumbs } from "./settings-breadcrumbs";
import { SettingMatches, settingMatches } from "./setting-matches";
import { DomainSetup } from "./domain-setup";
import type { Workspace } from "./api";

export { Setup } from "./settings-form";

function useSettingFocus() {
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (!hash) return undefined;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(hash);
      if (!target || target.classList.contains("setting-group")) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      const details = target.closest("details");
      if (details) details.open = true;
      const control = target.querySelector<HTMLElement>("input,select,textarea,summary");
      control?.focus();
      target.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);
}
export function Settings({
  space,
  section,
  domain,
}: {
  space: Workspace;
  section?: string;
  domain?: string;
}) {
  const [query, setQuery] = useState("");
  const pages = settingSections(space),
    current = pages.find((p) => p.id === section);
  useSettingFocus();
  const breadcrumb = (
    <SettingsBreadcrumbs
      sections={pages}
      section={section}
      domains={space.domains}
      domain={domain}
    />
  );
  if (section) {
    const selectedDomain = space.domains.find((candidate) => candidate.id === domain);
    return (
      <>
        {breadcrumb}
        <section className="settings settings-detail">
          <h1>{domain ? "Domain setup" : current?.title || "Section unavailable"}</h1>
          {domain ? (
            selectedDomain ? (
              <DomainSetup
                key={domain}
                domains={[selectedDomain]}
                mailboxes={space.managed}
                expanded
              />
            ) : (
              <p>Domain unavailable.</p>
            )
          ) : (
            current && (
              <div className="settings-workspace">
                <nav className="settings-rail" aria-label="Settings sections">
                  {pages.map((page) => (
                    <Link
                      key={page.id}
                      to="/settings/$section"
                      params={{ section: page.id }}
                      aria-current={page.id === section ? "page" : undefined}
                    >
                      <page.icon size={16} />
                      {page.title}
                    </Link>
                  ))}
                </nav>
                <SettingGroups groups={current.groups} />
              </div>
            )
          )}
        </section>
      </>
    );
  }
  const needle = query.trim().toLowerCase(),
    matches = pages.filter((p) =>
      (p.title + " " + p.summary + " " + p.keywords).toLowerCase().includes(needle),
    );
  const controls = settingMatches(needle, space);
  const library =
    !!needle &&
    ["contacts", "contact", "templates", "template", "address book"].includes(needle) &&
    space.mailboxes.some((b) => b.can_edit);
  return (
    <>
      {breadcrumb}
      <section className="settings settings-home">
        <h1>Settings</h1>
        <label className="settings-search">
          <Search size={18} />
          <input
            type="search"
            placeholder="Find a setting…"
            aria-label="Find a setting"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {(controls.length > 0 || library) && (
          <SettingMatches matches={controls} library={library} space={space} />
        )}
        <SettingsDirectory matches={matches} />
        {!matches.length && !controls.length && !library && (
          <p role="status">
            No settings match “{query}”.{" "}
            <button className="quiet" onClick={() => setQuery("")}>
              Clear search
            </button>
          </p>
        )}
      </section>
    </>
  );
}

function SettingsDirectory({ matches }: { matches: ReturnType<typeof settingSections> }) {
  return (
    <nav className="settings-categories" aria-label="Settings categories">
      {[
        { name: "Your mailbox", ids: ["personal", "mail", "data"] },
        { name: "Workspace", ids: ["mailboxes", "people", "integrations"] },
        { name: "Installation", ids: ["operations", "about"] },
      ].map((group) => {
        const items = matches.filter((p) => group.ids.includes(p.id));
        return (
          items.length > 0 && (
            <section key={group.name}>
              <h2>{group.name}</h2>
              <div className="settings-directory">
                {items.map((p) => (
                  <Link
                    key={p.id}
                    aria-label={p.title}
                    to="/settings/$section"
                    params={{ section: p.id }}
                  >
                    <span className="category-icon">
                      <p.icon size={20} />
                    </span>
                    <span>
                      <strong>{p.title}</strong>
                      <small>{p.summary}</small>
                    </span>
                    <ChevronRight size={15} />
                  </Link>
                ))}
              </div>
            </section>
          )
        );
      })}
    </nav>
  );
}
