import { priceSelection, splitPayments, type Payment, type Price } from "./pricing";
import type { ProposalContent } from "./schema";
import { milestoneDate, scheduleSelection, type Schedule } from "./timeline";

/** Everything shown for one configuration. The browser previews it; the server recomputes it. */
export interface Quote {
  ids: string[];
  price: Price;
  schedule: Schedule;
  payments: (Payment & { dueOn: string })[];
}

export type Quotable = Pick<
  ProposalContent,
  "deliverables" | "choiceGroups" | "discounts" | "milestones" | "capacityHoursPerWeek" | "bufferPercent" | "startOn"
>;

export function quote(content: Quotable, ids: string[], today: string): Quote {
  const price = priceSelection(content, ids);
  const schedule = scheduleSelection(content, ids, today);
  const payments = splitPayments(price.totalMinor, content.milestones).map((payment) => ({
    ...payment,
    dueOn: milestoneDate(schedule, payment.milestone.progressBp),
  }));
  return { ids, price, schedule, payments };
}
