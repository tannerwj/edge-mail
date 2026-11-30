import { ChevronRight, Globe, type LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Crumb, type BreadcrumbItem } from "./breadcrumb";
import type { Workspace } from "./api";

export function SettingsBreadcrumbs({
  sections: pages,
  section,
  domains,
  domain,
}: {
  sections: { id: string; title: string; icon: LucideIcon }[];
  section?: string;
  domains: Workspace["domains"];
  domain?: string;
}) {
  const options: BreadcrumbItem[] = pages.map((page) => ({
    id: page.id,
    label: page.title,
    icon: page.icon,
    href: { to: "/settings/$section", params: { section: page.id } },
    selected: page.id === section,
  }));
  const title = section
    ? (options.find((option) => option.selected)?.label ?? "Unavailable")
    : "Settings";
  return (
    <nav className="mailbox-context settings-context" aria-label="Settings breadcrumb">
      <div>
        {section && (
          <>
            <Link to="/settings">All settings</Link>
            <ChevronRight size={14} aria-hidden="true" />
          </>
        )}
        <Crumb label={title} description="Switch settings section" items={options} />
        {domain && (
          <>
            <ChevronRight size={14} aria-hidden="true" />
            <Crumb
              label={domains.find((option) => option.id === domain)?.name ?? "Domain setup"}
              description="Switch domain setup"
              items={domains.map((option) => ({
                id: option.id,
                label: option.name,
                icon: Globe,
                href: { to: "/domains/$domain/setup", params: { domain: option.id } },
                selected: option.id === domain,
              }))}
            />
          </>
        )}
      </div>
    </nav>
  );
}
