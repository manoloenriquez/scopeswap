"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { selectionSchema, STATUSES } from "@/domain/schema";
import { openClientDesk } from "@/server";
import type { ClientFailure } from "@/server/services";

/** Actions for whoever holds the link. The token is the credential and is checked on every call. */

export type ActionResult = { ok: true } | { ok: false; message: string; stale?: boolean };

const link = { token: z.string().min(20).max(64), versionId: z.string().min(1).max(64) };
/** The date the client's page was quoting from. Only used to detect that the schedule has moved. */
const quotedOn = z.iso.date();
const clientName = z.string().trim().min(2, "Enter your full name.").max(120);

const MESSAGES: Record<ClientFailure, string> = {
  not_found: "This link is no longer active. Ask the studio for a new one.",
  stale: "A newer version of this proposal was published. Reload to see it before deciding.",
  expired: "This proposal has expired. Ask the studio to extend it.",
  accepted: "This proposal has already been accepted.",
  declined: "This proposal has already been declined.",
  limit: "The studio has already received 20 configurations for this version. Contact them directly to continue.",
  rescheduled: "The dates have moved since you opened this page. Reload to see the current schedule before you decide.",
  invalid_selection: "This combination isn't available in the current version. Reload and try again.",
};
const failed = (reason: ClientFailure): ActionResult => ({
  ok: false,
  message: MESSAGES[reason],
  stale: reason !== "limit",
});
const invalid = (error: z.ZodError): ActionResult => ({ ok: false, message: error.issues[0]?.message ?? "Check the form and try again." });

export async function recordViewAction(token: string, versionId: string): Promise<void> {
  const input = z.object(link).safeParse({ token, versionId });
  if (input.success) await (await openClientDesk()).recordView(input.data.token, input.data.versionId);
}

export async function isCurrentAction(token: string, versionId: string, status: string, day: string): Promise<boolean> {
  const input = z.object({ ...link, status: z.enum(STATUSES), quotedOn }).safeParse({ token, versionId, status, quotedOn: day });
  return input.success && (await openClientDesk()).isCurrent(input.data.token, input.data.versionId, input.data.status, input.data.quotedOn);
}

const acceptSchema = z.object({
  ...link,
  ids: selectionSchema,
  quotedOn,
  clientName,
  confirmed: z.literal(true, "Tick the box to confirm."),
});
export async function acceptAction(input: z.input<typeof acceptSchema>): Promise<ActionResult> {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { token, versionId, ids, clientName: name, quotedOn: day } = parsed.data;
  const result = await (await openClientDesk()).accept({ token, versionId, ids, clientName: name, quotedOn: day });
  if (!result.ok) return failed(result.reason);
  refresh();
  return { ok: true };
}

const declineSchema = z.object({ ...link, clientName, reason: z.string().trim().max(1000) });
export async function declineAction(input: z.input<typeof declineSchema>): Promise<ActionResult> {
  const parsed = declineSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const result = await (await openClientDesk()).decline(parsed.data);
  if (!result.ok) return failed(result.reason);
  refresh();
  return { ok: true };
}

const sendSchema = z.object({ ...link, ids: selectionSchema, quotedOn, clientName, message: z.string().trim().max(1000) });
export async function sendConfigurationAction(input: z.input<typeof sendSchema>): Promise<ActionResult> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const result = await (await openClientDesk()).sendConfiguration(parsed.data);
  return result.ok ? { ok: true } : failed(result.reason);
}
