import type { ProposalContent } from "./schema";

/**
 * Schedule assumptions:
 *  - The studio is one pool of `capacityHoursPerWeek`, spread evenly over Monday to Friday.
 *  - Selected work is done one item after another, so length is total effort over capacity.
 *  - `bufferPercent` is added to effort for reviews and revisions.
 *  - Part days round up. Public holidays are not modelled.
 *  - Work starts on the later of the planned start and `today`, moved to a weekday.
 */

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function nextWorkday(iso: string): string {
  const date = toDate(iso);
  const day = date.getUTCDay();
  const skip = day === 6 ? 2 : day === 0 ? 1 : 0;
  return toIso(new Date(date.getTime() + skip * DAY));
}

/** The date of the nth working day, where the start itself is day 1. Zero returns the start. */
export function workdayDate(startIso: string, n: number): string {
  const start = nextWorkday(startIso);
  if (n <= 1) return start;
  const date = toDate(start);
  const offset = n - 1;
  const position = date.getUTCDay() - 1 + (offset % 5);
  const days = Math.floor(offset / 5) * 7 + (offset % 5) + (position > 4 ? 2 : 0);
  return toIso(new Date(date.getTime() + days * DAY));
}

export function workingDaysFor(effortHours: number, capacityHoursPerWeek: number, bufferPercent: number): number {
  // Effort comes in half hours, so doubling keeps the whole ratio in integers.
  const numerator = effortHours * 2 * (100 + bufferPercent) * 5;
  const denominator = 2 * 100 * capacityHoursPerWeek;
  return Math.ceil(numerator / denominator);
}

export interface Schedule {
  effortHours: number;
  workingDays: number;
  startOn: string;
  deliverOn: string;
}

type Plan = Pick<ProposalContent, "deliverables" | "capacityHoursPerWeek" | "bufferPercent" | "startOn">;

export function scheduleSelection(plan: Plan, selected: Iterable<string>, today: string): Schedule {
  const ids = new Set(selected);
  let effortHours = 0;
  for (const item of plan.deliverables) if (ids.has(item.id)) effortHours += item.effortHours;
  const workingDays = workingDaysFor(effortHours, plan.capacityHoursPerWeek, plan.bufferPercent);
  const startOn = nextWorkday(plan.startOn && plan.startOn > today ? plan.startOn : today);
  return { effortHours, workingDays, startOn, deliverOn: workdayDate(startOn, workingDays) };
}

/** When a milestone falls due: kickoff at 0, delivery at 10000. */
export function milestoneDate(schedule: Schedule, progressBp: number): string {
  return workdayDate(schedule.startOn, Math.ceil((schedule.workingDays * progressBp) / 10_000));
}

export function todayIn(timezone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toDate(iso).getTime() + days * DAY));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY);
}
