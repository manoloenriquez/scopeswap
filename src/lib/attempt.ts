import { unstable_rethrow } from "next/navigation";

/** Runs a Server Action and turns a dropped connection or crash into a message, not a blank screen. */
export async function attempt<T extends { ok: boolean }>(run: () => Promise<T>): Promise<T | { ok: false; message: string }> {
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }
}
