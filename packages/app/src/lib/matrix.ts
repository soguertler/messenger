import type { Credentials } from "@messenger/bindings/client";
import { clearLegacyStorage, readLegacyStorage } from "@/lib/legacy-storage";
import { connect, purgeSession, type MatrixClient } from "@/lib/state/client";
import type { WorkerRestoreStage } from "@/lib/state/protocol";
export type { MatrixClient };
export type StartupStage = "app" | "session" | "storage" | WorkerRestoreStage | "ready";

export async function signIn(credentials: Credentials) {
  const account = "messenger-" + crypto.randomUUID();
  const client = await connect({ type: "login", credentials, account });
  if (!client) throw new Error("The worker could not start the Matrix session.");
  return client;
}

export async function restore(onProgress?: (stage: StartupStage) => void, signal?: AbortSignal) {
  signal?.throwIfAborted();
  onProgress?.("session");
  let browser;
  try {
    browser = readLegacyStorage();
  } catch {
    // Browser storage can be disabled independently of OPFS.
  }
  onProgress?.("storage");
  const client = await connect(
    { type: "restore", ...(browser && { browser }) },
    onProgress,
    signal,
  );
  if (browser) {
    try {
      clearLegacyStorage(browser);
    } catch {
      /* Legacy data has already been imported. */
    }
  }
  return client;
}

export async function signOut(client: MatrixClient): Promise<string> {
  const warnings: string[] = [];
  await client.endSession();
  try {
    await waitFor(client.logout(), 5000);
  } catch {
    warnings.push(
      "Signed out on this browser. The homeserver could not confirm session revocation.",
    );
  }
  client.close();
  try {
    await waitFor(purgeSession(client.store), 3000);
  } catch {
    warnings.push("Local account data could not be fully removed yet.");
  }
  return warnings.join(" ");
}

export function purgeRevokedSession(store: string) {
  void purgeSession(store).catch((error: unknown) =>
    console.warn("Could not remove revoked session data", error),
  );
}

async function waitFor(operation: Promise<void>, timeout: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Operation timed out")), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function failure(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
