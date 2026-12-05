import { AttachmentLibrary } from "./attachment-library";
import { MailboxContext } from "./mailbox-context";
import { lastMailLink } from "./last-mail-view";
import { InboxViews } from "./inbox-views";
import { WorkspaceBar } from "./workspace-bar";
import { Attention } from "./attention";
import { feedbackContext } from "./feedback-context";
import { WorkspaceDialog } from "./workspace-dialog";
import { AddressSidebar } from "./address-sidebar";
import { CombinedWork } from "./combined-work";
import { Sidebar } from "./sidebar";
import { Inbox } from "./inbox";
import { Approvals } from "./approvals";
import { TriageNotice } from "./triage-notice";
import { Status } from "./mail-display";
import { Consent } from "./consent";
import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Link,
  Navigate,
  useLocation,
  useNavigate,
  type HistoryState,
} from "@tanstack/react-router";
import "./style.css";
import { useLive } from "./live";
import { guardOffline } from "./offline";
import { api, type Box, type Session, type Workspace, sessionSchema, spaceSchema } from "./api";
const ProjectFeedback = React.lazy(() =>
  import("./project-feedback").then((m) => ({ default: m.ProjectFeedback })),
);
const Settings = React.lazy(() => import("./settings").then((m) => ({ default: m.Settings })));
const Setup = React.lazy(() => import("./settings").then((m) => ({ default: m.Setup })));

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
import { Outbox } from "./outbox";
import { Drafts } from "./drafts";
import { ComposeDesk } from "./compose-desk";
import { useComposeSession } from "./compose-session";
import {
  useMailLocation,
  attachmentRoute,
  destination,
  draftRoute,
  allMessageRoute,
  domainMessageRoute,
  combinedSearchRoutes,
  sentRoutes,
  searchRoute,
  searchMessageRoute,
  folderRoute,
  messageRoute,
  type MailView,
} from "./navigation";
document.documentElement.dataset.color = localStorage.getItem("edge-mail-color") || "system";
const theme = localStorage.getItem("edge-mail-layout");
if (theme === "compact") document.documentElement.dataset.theme = theme;
function workspaceBox(space: Workspace | undefined, background: MailView) {
  const scope = space?.mailboxes.filter(
    (b) => !background.domain || b.domain_id === background.domain,
  );
  return background.box
    ? scope?.find((b) => b.id === background.box)
    : (background.view === "unified" && scope?.find((b) => b.can_edit)) || scope?.[0];
}
function workspaceBackground(location: MailView, history: HistoryState): MailView {
  if (location.draft) return history.composeBehind || { box: location.box, folder: "drafts" };
  if (location.folder === "addresses") return history.addressesBehind || { box: location.box };
  if (location.view === "settings" && location.section === "feedback") return { view: "settings" };
  return location;
}
function composeRoute(view: MailView) {
  return view.draft && view.box ? { id: view.draft, box: view.box } : undefined;
}
function addressReturn(view: MailView, box: string) {
  return view.view === "settings"
    ? { to: "/settings/$section", params: { section: view.section ?? "mailboxes" } }
    : destination({ ...view, box: view.box ?? box });
}
function resumeEntry(entry: boolean, view: MailView, email: string, space: Workspace) {
  if (entry && !Object.values(view).some(Boolean) && window.location.pathname !== "/setup")
    return lastMailLink(email, space);
  return undefined;
}
function Desk({ session }: { session: Session }) {
  const { entry, location, legacySearch } = useMailLocation();
  const q = useQuery({
    queryKey: ["workspace"],
    refetchInterval: (query) => ((query.state.data?.mailboxes.length ?? 0) > 1 ? 15000 : false),
    queryFn: () => api("workspace").then((v) => spaceSchema.parse(v)),
  });
  const space = q.data;
  const history = useLocation({ select: (l) => l.state });
  const navigate = useNavigate();
  const [diagnostics, setDiagnostics] = React.useState<string>();
  const legacyFeedback = location.view === "settings" && location.section === "feedback";
  const background = workspaceBackground(location, history);
  const box = workspaceBox(space, background);
  const addressBox =
    location.folder === "addresses"
      ? space?.mailboxes.find((item) => item.id === location.box)
      : undefined;
  const route = composeRoute(location);
  const compose = useComposeSession(session.email, route);
  useLive(box?.id);
  React.useEffect(() => {
    document.title = space?.name || "Edge Mail";
  }, [space?.name]);
  if (!space) return <Status error={q.error} />;
  if (entry && location.view === "settings") return <Navigate to="/settings" replace />;
  const last = resumeEntry(entry, location, session.email, space);
  if (last) return <Navigate {...last} replace />;
  const selectedBox = location.box || box?.id;
  if ((entry || legacySearch) && selectedBox)
    return <Navigate {...destination({ ...location, box: selectedBox })} replace />;

  const openFeedback = () =>
    setDiagnostics(
      feedbackContext(
        location.draft ? background : location,
        compose.desk.active ? "Compose" : undefined,
      ),
    );
  return (
    <>
      <MailWorkspace
        session={session}
        space={space}
        box={box}
        location={background}
        feedback={openFeedback}
        composing={!!compose.desk.active}
        panel={
          addressBox && (
            <AddressSidebar
              box={addressBox}
              close={() => {
                void navigate({ ...addressReturn(background, addressBox.id), replace: true }).then(
                  () =>
                    document
                      .querySelector<HTMLElement>(
                        '.address-link[href$="/' + addressBox.id + '/addresses"]',
                      )
                      ?.focus({ preventScroll: true }),
                );
              }}
            />
          )
        }
      />

      {(diagnostics || legacyFeedback) && (
        <WorkspaceDialog
          title="Feedback"
          onClose={() => {
            setDiagnostics(undefined);
            if (legacyFeedback) void navigate({ to: "/settings/about", replace: true });
          }}
        >
          <React.Suspense fallback={<p role="status">Opening feedback…</p>}>
            <ProjectFeedback
              key={session.email}
              email={session.email}
              context={diagnostics || feedbackContext(background)}
            />
          </React.Suspense>
        </WorkspaceDialog>
      )}
      <TriageNotice />
      <ComposeDesk
        key={session.email}
        user={session.email}
        compose={compose}
        boxes={space.mailboxes}
        route={route}
      />
    </>
  );
}
function EmptyWorkspace({ space, unavailable }: { space: Workspace; unavailable: boolean }) {
  const hasDomain = space.domains.length > 0;
  const canSetUp = hasDomain || space.user.role !== "member";
  return (
    <section className="settings">
      <h1>{unavailable ? "Mailbox unavailable" : "No mailboxes yet"}</h1>
      {unavailable && space.mailboxes.length > 0 ? (
        <Link to="/inboxes">Back to all inboxes</Link>
      ) : canSetUp ? (
        <>
          <p>
            {hasDomain
              ? "Create a mailbox on a domain you manage."
              : "Add a receiving domain, then create your first mailbox."}
          </p>
          <Link to="/settings/$section" params={{ section: "mailboxes" }}>
            Set up a mailbox
          </Link>
        </>
      ) : (
        <p>Ask an owner to share a mailbox with you.</p>
      )}
    </section>
  );
}
function MailWorkspace({
  session,
  space,
  box,
  location,
  composing,
  feedback,
  panel,
}: {
  session: Session;
  space: Workspace;
  box?: Box;
  location: MailView;
  composing: boolean;
  feedback: () => void;
  panel?: React.ReactNode;
}) {
  const sidebarBox =
    location.view === "unified" ? workspaceBox(space, { ...location, box: undefined }) : box;
  const composeBox = location.message && box?.can_edit ? box : sidebarBox;
  return (
    <div className="app" data-addresses={!!panel} data-composing={composing}>
      <Sidebar
        composeBox={composeBox}
        space={space}
        session={session}
        box={sidebarBox}
        view={location}
      />
      <main>
        <WorkspaceBar
          key={JSON.stringify(location)}
          email={session.email}
          feedback={feedback}
          view={location}
          box={box ?? space.mailboxes[0]}
          space={space}
        />
        <WorkspaceNavigation box={box} space={space} view={location} />
        <InboxViews email={session.email} view={location} space={space} />
        {location.view === "domain-setup" ? (
          <React.Suspense fallback={<p role="status">Opening domain setup…</p>}>
            <Settings space={space} section="mailboxes" domain={location.domain} />
          </React.Suspense>
        ) : location.view === "attention" ? (
          <Attention space={space} />
        ) : location.view === "attachments" ? (
          <AttachmentLibrary />
        ) : location.view === "approvals" ? (
          <section className="settings">
            <h1>Approvals</h1>
            <Approvals />
          </section>
        ) : location.view === "unified" &&
          (location.folder === "drafts" || location.folder === "scheduled") ? (
          <CombinedWork key={location.folder} folder={location.folder} boxes={space.mailboxes} />
        ) : location.view === "unified" && space.mailboxes.length > 0 ? (
          <Inbox
            key={JSON.stringify([location.domain, location.q, location.folder])}
            space={space}
            box={box}
            view={location}
          />
        ) : location.view === "settings" ? (
          <React.Suspense fallback={<p role="status">Opening settings…</p>}>
            <Settings space={space} section={location.section} />
          </React.Suspense>
        ) : (
          <MailboxFolder box={box} space={space} view={location} />
        )}
      </main>
      {panel}
    </div>
  );
}
function WorkspaceNavigation({
  box,
  space,
  view,
}: {
  box?: Box;
  space: Workspace;
  view: MailView;
}) {
  const mailView = !view.view || view.view === "unified";
  if (!mailView || !space.mailboxes.length) return null;
  return (
    <MailboxContext box={!view.view || view.message ? box : undefined} view={view} space={space} />
  );
}
function MailboxFolder({ box, space, view }: { box?: Box; space: Workspace; view: MailView }) {
  if (!box) return <EmptyWorkspace space={space} unavailable={!!view.box} />;
  if (view.folder === "outbox" || view.folder === "scheduled")
    return <Outbox box={box} scheduled={view.folder === "scheduled"} />;
  if (view.draft || view.folder === "drafts") return <Drafts box={box} />;
  return (
    <Inbox
      key={JSON.stringify([box.id, view.folder, view.q])}
      box={box}
      space={space}
      view={view}
    />
  );
}
function App() {
  const q = useQuery({
    queryKey: ["session"],
    queryFn: () => api("session").then((v) => sessionSchema.parse(v)),
  });
  if (!q.data) return <Status error={q.error} />;
  if (q.data.setup)
    return (
      <React.Suspense fallback={<p role="status">Opening setup…</p>}>
        <Setup />
      </React.Suspense>
    );
  if (!q.data.role)
    return (
      <div className="standalone">
        <h1>No access</h1>
        <p>Ask the instance owner to add {q.data.email}.</p>
      </div>
    );
  return <Desk session={q.data} />;
}
const root = createRootRoute();
const mail = createRoute({ getParentRoute: () => root, id: "mail-workspace", component: App });
const routes = [
  "/",
  "/app",
  "/setup",
  "/settings",
  "/settings/$section",
  "/inboxes",
  attachmentRoute,
  "/approvals",
  "/attention",
  "/domains/$domain/inbox",
  "/domains/$domain/setup",
  "/mailboxes/$box/drafts",
  searchRoute,
  searchMessageRoute,
  folderRoute,
  messageRoute,
  draftRoute,
  allMessageRoute,
  domainMessageRoute,
  ...combinedSearchRoutes,
  ...sentRoutes,
  "/inboxes/drafts",
  "/inboxes/scheduled",
].map((path) =>
  createRoute({
    getParentRoute: () => mail,
    path,
    validateSearch: (raw: Record<string, unknown>): MailView => ({
      draft: typeof raw.draft === "string" ? raw.draft : undefined,
      q: typeof raw.q === "string" ? raw.q : undefined,
      folder: typeof raw.folder === "string" ? raw.folder : undefined,
      box: typeof raw.box === "string" ? raw.box : undefined,
      message: typeof raw.message === "string" ? raw.message : undefined,
      view: raw.view === "settings" ? "settings" : undefined,
    }),
  }),
);
const authorization = createRoute({
  getParentRoute: () => root,
  path: "/oauth/authorize",
  component: Consent,
});
const router = createRouter({
  routeTree: root.addChildren([mail.addChildren(routes), authorization]),
});
guardOffline();
const container = document.getElementById("root");
if (!container) throw new Error("Missing application root");
createRoot(container).render(
  <QueryClientProvider client={client}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
