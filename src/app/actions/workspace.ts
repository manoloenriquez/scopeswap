"use server";
import { cookies, headers } from "next/headers";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { PublishIssue } from "@/domain/publish-checks";
import { CURRENCIES, proposalContentSchema, settingsSchema, type ProposalContent, type Settings } from "@/domain/schema";
import { openWorkspace, passphrase, resetDemoData, signInToAccount, signOutOfAccount, usesAccounts } from "@/server";
import { isImage } from "@/server/logo";
import { issueSession, matchesPassphrase, SESSION_COOKIE, SESSION_DAYS } from "@/server/access";

/** Every action starts with `openWorkspace`, which refuses anyone who may not be here. */

type Failure = { ok: false; message: string };
const GONE: Failure = { ok: false, message: "This proposal no longer exists." };
const id = z.string().min(1).max(64);

const createSchema = z.object({
  title: z.string().trim().min(1, "Enter a project title.").max(200),
  client: z.string().trim().min(1, "Enter the client's name or company.").max(160),
  currency: z.enum(CURRENCIES),
});
export async function createProposalAction(input: z.input<typeof createSchema>): Promise<Failure | { ok: true }> {
  const workspace = await openWorkspace();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]!.message };
  redirect(`/proposals/${await workspace.create(parsed.data)}/edit`);
}

export async function duplicateProposalAction(proposalId: string): Promise<Failure | { ok: true; id: string }> {
  const workspace = await openWorkspace();
  const copy = await workspace.duplicate(id.parse(proposalId));
  if (!copy) return GONE;
  refresh();
  return { ok: true, id: copy };
}

export async function setArchivedAction(proposalId: string, archived: boolean): Promise<Failure | { ok: true }> {
  const workspace = await openWorkspace();
  if (!(await workspace.setArchived(id.parse(proposalId), z.boolean().parse(archived)))) return GONE;
  refresh();
  return { ok: true };
}

export async function deleteProposalAction(proposalId: string): Promise<Failure | { ok: true }> {
  const workspace = await openWorkspace();
  const result = await workspace.delete(id.parse(proposalId));
  if (result === "has_acceptance") return { ok: false, message: "Accepted proposals are kept as a record. Archive it instead." };
  if (result === "not_found") return GONE;
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function replaceLinkAction(proposalId: string): Promise<Failure | { ok: true }> {
  const workspace = await openWorkspace();
  if (!(await workspace.replaceShareToken(id.parse(proposalId)))) return GONE;
  refresh();
  return { ok: true };
}

export type SaveDraftResult = { ok: true; revision: number } | { ok: false; reason: "conflict" | "locked" | "not_found" | "invalid"; message: string };
export async function saveDraftAction(proposalId: string, content: ProposalContent, revision: number): Promise<SaveDraftResult> {
  const workspace = await openWorkspace();
  const parsed = proposalContentSchema.safeParse(content);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { ok: false, reason: "invalid", message: `One field can't be saved (${issue.path.join(" › ")}): ${issue.message}` };
  }
  const result = await workspace.saveDraft(id.parse(proposalId), parsed.data, z.number().int().parse(revision));
  if (result.ok) return { ok: true, revision: result.revision };
  const message = {
    conflict: "This proposal was changed in another tab, so your edits here can't be saved.",
    locked: "The client accepted this proposal while you were editing. Changes saved before that are kept.",
    not_found: "This proposal no longer exists.",
  }[result.reason];
  return { ok: false, reason: result.reason, message };
}

export type PublishActionResult = { ok: true; versionNumber: number; revision: number; shareToken: string } | { ok: false; message: string; issues?: PublishIssue[] };
export async function publishAction(proposalId: string, revision: number): Promise<PublishActionResult> {
  const workspace = await openWorkspace();
  const result = await workspace.publish(id.parse(proposalId), z.number().int().parse(revision));
  if (result.ok) {
    const detail = await workspace.detail(proposalId);
    revalidatePath("/dashboard");
    return { ok: true, versionNumber: result.version.number, revision: result.revision, shareToken: detail!.proposal.shareToken };
  }
  if (result.reason === "invalid") return { ok: false, message: "Fix the items below, then publish.", issues: result.issues };
  const message = {
    conflict: "This proposal was changed in another tab. Reload, review the changes, and publish again.",
    locked: "This proposal is accepted. Open a new revision to change it.",
    not_found: GONE.message,
  }[result.reason];
  return { ok: false, message };
}

const sourceSchema = z.object({ versionId: id.optional(), configurationId: id.optional(), keepDraft: z.boolean().optional() });
export async function openRevisionAction(proposalId: string, from: z.input<typeof sourceSchema>): Promise<Failure | { ok: true }> {
  const workspace = await openWorkspace();
  const result = await workspace.openRevision(id.parse(proposalId), sourceSchema.parse(from));
  if (!result.ok) return result.reason === "conflict" ? { ok: false, message: "The draft just changed. Try again." } : GONE;
  redirect(`/proposals/${proposalId}/edit`);
}

export type SettingsErrors = Partial<Record<keyof Settings, string>>;
export async function updateSettingsAction(input: Settings): Promise<{ ok: true } | { ok: false; message: string; errors?: SettingsErrors }> {
  const workspace = await openWorkspace();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const errors: SettingsErrors = {};
    for (const issue of parsed.error.issues) errors[issue.path[0] as keyof Settings] ??= issue.message;
    return { ok: false, message: "Some fields need attention.", errors };
  }
  if (parsed.data.logoDataUrl && !isImage(parsed.data.logoDataUrl)) {
    return { ok: false, message: "The logo must be a PNG, JPEG or WebP image.", errors: { logoDataUrl: "Choose a PNG, JPEG or WebP image." } };
  }
  await workspace.updateSettings(parsed.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function resetDemoAction(): Promise<{ ok: true } | Failure> {
  if (usesAccounts()) return { ok: false, message: "This workspace has no samples." };
  await resetDemoData();
  revalidatePath("/dashboard");
  return { ok: true };
}

const attempts = { count: 0, since: 0 };
/** Shared by everyone on this server. It also keeps guesses from using up Supabase's limit, which token renewals share. */
function tooManyAttempts(): boolean {
  const now = Date.now();
  if (now - attempts.since > 60_000) Object.assign(attempts, { count: 0, since: now });
  return ++attempts.count > 10;
}
const TOO_MANY = { message: "Too many attempts. Wait a minute and try again." };

export async function signInAction(_: { message: string } | null, form: FormData): Promise<{ message: string } | null> {
  if (usesAccounts()) {
    if (tooManyAttempts()) return TOO_MANY;
    const failure = await signInToAccount(String(form.get("email") ?? "").trim().slice(0, 320), String(form.get("password") ?? "").slice(0, 500));
    if (failure) return { message: failure };
    attempts.count = 0;
    redirect("/dashboard");
  }
  const secret = passphrase();
  if (!secret) redirect("/dashboard");
  if (tooManyAttempts()) return TOO_MANY;
  if (!matchesPassphrase(secret, String(form.get("passphrase") ?? "").slice(0, 500))) return { message: "That passphrase isn't right." };
  attempts.count = 0;
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(SESSION_COOKIE, issueSession(secret), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_DAYS * 86_400 });
  redirect("/dashboard");
}

export async function signOutAction(): Promise<void> {
  if (usesAccounts()) await signOutOfAccount();
  else (await cookies()).delete(SESSION_COOKIE);
  redirect("/sign-in");
}
