import { MessengerGlobals } from "@/globals";
import { createFileRoute } from "@tanstack/react-router";
import { Messenger } from "@/messenger";
import {
  Workspace,
  type WorkspaceLocation,
  type WorkspaceProps,
} from "@/components/default/shell/workspace";

function RoutedWorkspace(props: WorkspaceProps) {
  const location = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <Workspace
      {...props}
      navigation={{
        location,
        go: (search, replace = false) => {
          void navigate({ search, replace });
        },
      }}
    />
  );
}

export const Route = createFileRoute("/")({
  validateSearch: (search): WorkspaceLocation => ({
    room: (typeof search["room"] === "string" && search["room"]) || undefined,
    space: (typeof search["space"] === "string" && search["space"]) || undefined,
    event:
      (typeof search["event"] === "string" && search["event"].startsWith("$") && search["event"]) ||
      undefined,
    panel: search["panel"] === "settings" ? "settings" : undefined,
  }),
  component: () => (
    <MessengerGlobals>
      <Messenger components={{ Workspace: RoutedWorkspace }} />
    </MessengerGlobals>
  ),
});
