import { type Group } from "./settings-group";
import { WorkspaceName } from "./workspace-name";
import { MailboxDirectory } from "./mailbox-directory";
import {
  SlidersHorizontal,
  Inbox,
  Workflow,
  Users,
  Plug,
  Activity as Pulse,
  Archive,
  Info,
} from "lucide-react";
import { Form, type Field } from "./settings-form";
import { MailboxQuota } from "./mailbox-quota";
import { PersonErasure } from "./person-erasure";
import { VersionSettings } from "./version";
import { ReceivingAddresses, UnknownRecipients } from "./disposable";
import { Approvals } from "./approvals";
import { People } from "./people";
import { Webhooks } from "./webhooks";
import { ErasureReceipts } from "./erasure";
import { Signatures } from "./identities";
import { NotificationSettings } from "./notifications";
import { Portability } from "./portability";
import { Activity } from "./activity";
import { Screening } from "./screening";
import { AgentConnection } from "./agent-connection";
import { AgentSettings } from "./agents";
import { Rules } from "./rules";
import { Offboarding } from "./offboard";
import { type ReactNode } from "react";
import { api, type Workspace } from "./api";

import { DomainImport } from "./domain-import";
import { DomainSetup } from "./domain-setup";
import { OfflineSettings } from "./offline";
import { AggregateReports } from "./reports";
import { OperatingLimits } from "./operating-limits";
import { Suppressions } from "./suppressions";
import { Operations } from "./operations";
import { Appearance } from "./appearance";

type Props = { space: Workspace };
function mailboxField(space: Workspace): Field {
  return {
    key: "box",
    label: "Mailbox",
    options: space.managed.map((b) => ({ value: b.id, label: b.address })),
  };
}
function mailboxGroups(space: Workspace) {
  const admin = space.user.role !== "member",
    box = mailboxField(space);
  const directory = space.mailboxes.length + space.managed.length > 0;
  const create = group(
    "new-mailboxes",
    "Add mailboxes & domains",
    <>
      {admin && <DomainImport />}
      <div className="forms">
        {admin && (
          <div id="manual-domain">
            <Form
              title="Add domain"
              fields={[{ key: "name", label: "Domain name" }]}
              submit={(d) => api("domains", d)}
            />
          </div>
        )}
        {!!space.domains.length && (
          <div id="add-mailbox">
            <Form
              title="Add mailbox"
              fields={[
                { key: "name", label: "Display name" },
                { key: "address", label: "Mailbox address", type: "email" },
              ]}
              submit={(d) => api("mailboxes", d)}
            />
          </div>
        )}
        {!!space.managed.length && !!space.domains.length && (
          <div id="add-mailbox-alias">
            <Form
              title="Add alias"
              fields={[box, { key: "address", label: "Alias address", type: "email" }]}
              submit={(d) => api("mailboxes/" + d.box + "/aliases", d)}
            />
          </div>
        )}
      </div>
    </>,
  );
  return [
    ...(directory ? [group("mailbox-list", "Mailboxes", <MailboxDirectory space={space} />)] : []),
    ...(admin || space.domains.length ? [create] : []),
    ...(space.domains.length || directory
      ? [
          group(
            "receiving",
            "Receiving",
            <>
              {!!space.domains.length && (
                <DomainSetup domains={space.domains} mailboxes={space.managed} />
              )}
              <ReceivingAddresses space={space} />
              <UnknownRecipients space={space} />
            </>,
          ),
        ]
      : []),
  ];
}
function AccessSettings({ space }: Props) {
  const admin = space.user.role !== "member",
    box = mailboxField(space);
  const login: Field = { key: "email", label: "Sign-in email", type: "email" };
  return (
    <>
      {admin && <People space={space} />}
      {admin && !!space.domains.length && (
        <Form
          title="Assign domain admin"
          fields={[
            {
              key: "domain",
              label: "Domain",
              options: space.domains.map((d) => ({ value: d.id, label: d.name })),
            },
            login,
          ]}
          submit={(d) => api("domains/" + d.domain + "/admins", d)}
        />
      )}
      {!!space.managed.length && (
        <Form
          title="Share mailbox"
          fields={[
            box,
            { key: "email", label: "User email", type: "email" },
            {
              key: "role",
              label: "Role",
              options: ["reader", "editor", "owner"].map((value) => ({ value, label: value })),
            },
          ]}
          submit={(d) => api("mailboxes/" + d.box + "/members", d)}
        />
      )}
    </>
  );
}
function group(id: string, title: string, content: ReactNode): Group {
  return { id, title, content };
}
export function settingSections(space: Workspace) {
  return [...accountSections(space), ...systemSections(space)].filter((section) => section.show);
}
function accountSections(space: Workspace) {
  const admin = space.user.role !== "member",
    owner = space.user.role === "owner",
    managed = !!space.managed.length;
  return [
    {
      id: "personal",
      title: "Preferences",
      summary: "Appearance, keyboard shortcuts, notifications and offline reading.",
      keywords: "theme color compact push device workspace name brand",
      icon: SlidersHorizontal,
      show: true,
      groups: [
        group("display-and-devices", "Appearance & shortcuts", <Appearance />),
        ...(owner
          ? [group("branding", "Workspace", <WorkspaceName name={space.name || "Edge Mail"} />)]
          : []),
        group(
          "this-device",
          "Notifications & offline",
          <>
            <NotificationSettings />
            <OfflineSettings />
          </>,
        ),
      ],
    },
    {
      id: "mailboxes",
      title: "Mailboxes & domains",
      summary: "Import domains, connect addresses and manage aliases.",
      keywords: "cloudflare receiving DNS MX disposable unknown recipients postmaster",
      icon: Inbox,
      show: admin || managed || !!space.domains.length,
      groups: mailboxGroups(space),
    },
    {
      id: "mail",
      title: "Mail handling",
      summary: "Sending identities, signatures, rules and sender screening.",
      keywords: "forward destination vacation block spam allowlist filter automation",
      icon: Workflow,
      show: !!space.mailboxes.length,
      groups: [
        ...(space.mailboxes.some((box) => box.can_forward)
          ? [group("sending", "Sending", <Signatures space={space} />)]
          : []),
        group(
          "sorting-and-screening",
          "Rules & screening",
          <>
            <Rules mailboxes={space.mailboxes} />
            {managed && <Screening space={space} />}
          </>,
        ),
      ],
    },
    {
      id: "people",
      title: "People & access",
      summary: "Invite people, share mailboxes and manage access.",
      keywords: "permissions member roles domain administrator offboarding erase person",
      icon: Users,
      show: admin || managed,
      groups: [
        group("access", "People & sharing", <AccessSettings space={space} />),
        ...(admin
          ? [
              group(
                "offboarding",
                "Offboarding",
                <>
                  <Offboarding />
                  {owner && <PersonErasure />}
                </>,
              ),
            ]
          : []),
      ],
    },
  ];
}
function systemSections(space: Workspace) {
  const admin = space.user.role !== "member";
  const owner = space.user.role === "owner";
  const managed = !!space.managed.length;
  return [
    {
      id: "integrations",
      title: "Agents & integrations",
      summary: "Connected agents, API tokens, approvals and webhooks.",
      keywords: "OAuth MCP audit activity grant",
      icon: Plug,
      show: true,
      groups: [
        group(
          "agent-access",
          "Agents",
          <>
            <AgentConnection />
            <AgentSettings space={space} />
          </>,
        ),
        group(
          "integration-review",
          "Approvals & events",
          <>
            <Approvals />
            {!!space.mailboxes.length && <Activity space={space} />}
            <Webhooks space={space} />
          </>,
        ),
      ],
    },
    {
      id: "data",
      title: "Mail data",
      summary: "Import or export mail and review deletion receipts.",
      keywords: "mbox archive portability backup erase",
      icon: Archive,
      show: !!space.mailboxes.length,
      groups: [
        group(
          "data-tools",
          "Import, export & deletion",
          <>
            <Portability space={space} />
            <ErasureReceipts space={space} />
          </>,
        ),
      ],
    },
    {
      id: "operations",
      title: "Delivery & operations",
      summary: "Delivery health, quotas, backups and domain reports.",
      keywords: "limits budgets alerts storage suppression DMARC aggregate restore",
      icon: Pulse,
      show: admin || managed,
      groups: [
        ...(admin || (owner && managed)
          ? [
              group(
                "delivery-health",
                "Health & limits",
                <>
                  {admin && <Operations />}
                  {owner && managed && <MailboxQuota space={space} />}
                  {admin && <OperatingLimits owner={owner} />}
                </>,
              ),
            ]
          : []),
        group(
          "delivery-reports",
          "Reports & deliverability",
          <>
            {admin && <Suppressions owner={owner} />}
            <AggregateReports space={space} />
          </>,
        ),
      ],
    },
    {
      id: "about",
      title: "About Edge Mail",
      summary: "Version and release updates.",
      keywords: "upgrade support",
      icon: Info,
      show: true,
      groups: [group("version", "Updates", <VersionSettings />)],
    },
  ];
}
