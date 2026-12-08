import { MessengerSessionContext } from "@/session-context";
import type { ComponentType } from "react";
import { Login as BuiltInLogin, type LoginProps } from "@/components/default/shell/login";
import { Startup as BuiltInStartup, type StartupProps } from "@/components/default/shell/startup";
import {
  LoginRecovery as BuiltInLoginRecovery,
  type LoginRecoveryProps,
} from "@/components/default/shell/login-recovery";
import {
  Workspace as BuiltInWorkspace,
  type WorkspaceProps,
} from "@/components/default/shell/workspace";
import { useSession } from "@/hooks/use-session";

export interface ShellProps {
  components?: {
    Login?: ComponentType<LoginProps>;
    Startup?: ComponentType<StartupProps>;
    LoginRecovery?: ComponentType<LoginRecoveryProps>;
    Workspace?: ComponentType<WorkspaceProps>;
  };
}
export function Shell({
  components: {
    Login = BuiltInLogin,
    Startup = BuiltInStartup,
    LoginRecovery = BuiltInLoginRecovery,
    Workspace = BuiltInWorkspace,
  } = {},
}: ShellProps) {
  const {
    client,
    restoring,
    startupStage,
    busy,
    error,
    recovery,
    login,
    recover,
    skipRecovery,
    logout,
  } = useSession();
  return (
    <main className="messenger-shell">
      {restoring ? (
        <Startup stage={startupStage} />
      ) : client && recovery ? (
        <LoginRecovery recover={recover} skip={skipRecovery} busy={busy} error={error} />
      ) : client ? (
        <MessengerSessionContext.Provider value={{ client, logout }}>
          <Workspace sessionError={error} />
        </MessengerSessionContext.Provider>
      ) : (
        <Login login={login} restoring={restoring} busy={busy} error={error} />
      )}
    </main>
  );
}
