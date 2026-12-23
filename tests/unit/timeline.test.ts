import { describe, expect, it } from "vitest";
import { quote } from "@/domain/quote";
import { milestoneDate, nextWorkday, scheduleSelection, todayIn, workdayDate, workingDaysFor } from "@/domain/timeline";
import { content, item } from "./fixtures";

describe("timeline", () => {
  it("turns effort, capacity and buffer into whole working days", () => {
    expect(workingDaysFor(0, 40, 20)).toBe(0);
    expect(workingDaysFor(8, 40, 0)).toBe(1);
    expect(workingDaysFor(8.5, 40, 0)).toBe(2);
    expect(workingDaysFor(40, 40, 10)).toBe(6); // 5.5 rounds up
    expect(workingDaysFor(100, 30, 15)).toBe(20); // 19.17
    expect(workingDaysFor(50, 40, 20)).toBe(8); // 7.5
  });

  it("skips weekends", () => {
    expect(nextWorkday("2027-03-06")).toBe("2027-03-08"); // Saturday
    expect(nextWorkday("2027-03-07")).toBe("2027-03-08"); // Sunday
    expect(workdayDate("2027-03-01", 5)).toBe("2027-03-05"); // Monday to Friday
    expect(workdayDate("2027-03-01", 6)).toBe("2027-03-08");
    expect(workdayDate("2027-03-04", 3)).toBe("2027-03-08"); // Thursday, Friday, Monday
  });

  it("agrees with counting one day at a time", () => {
    for (const start of ["2027-03-01", "2027-03-03", "2027-03-05", "2027-03-06", "2027-12-30"]) {
      let day = nextWorkday(start);
      for (let n = 1; n < 40; n++) {
        expect(workdayDate(start, n)).toBe(day);
        day = nextWorkday(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
      }
    }
  });

  it("uses the later of the planned start and today", () => {
    const plan = content({ startOn: "2027-03-01" });
    expect(scheduleSelection(plan, ["a"], "2027-01-10").startOn).toBe("2027-03-01");
    expect(scheduleSelection(plan, ["a"], "2027-03-10").startOn).toBe("2027-03-10");
    expect(scheduleSelection({ ...plan, startOn: null }, ["a"], "2027-03-13").startOn).toBe("2027-03-15");
  });

  it("counts only selected effort", () => {
    const plan = content({ deliverables: [item("a", { effortHours: 40 }), item("b", { effortHours: 20 })] });
    expect(scheduleSelection(plan, ["a"], "2027-01-01")).toEqual({ effortHours: 40, workingDays: 5, startOn: "2027-03-01", deliverOn: "2027-03-05" });
    expect(scheduleSelection(plan, ["a", "b"], "2027-01-01").deliverOn).toBe("2027-03-10");
  });

  it("dates milestones across the schedule", () => {
    const schedule = { effortHours: 80, workingDays: 10, startOn: "2027-03-01", deliverOn: "2027-03-12" };
    expect(milestoneDate(schedule, 0)).toBe("2027-03-01");
    expect(milestoneDate(schedule, 5000)).toBe("2027-03-05");
    expect(milestoneDate(schedule, 10_000)).toBe("2027-03-12");
  });

  it("combines price, schedule and payments into one quote", () => {
    const plan = content({
      milestones: [
        { id: "end", title: "End", description: "", shareBp: 5000, progressBp: 10_000 },
        { id: "start", title: "Start", description: "", shareBp: 5000, progressBp: 0 },
      ],
    });
    const q = quote(plan, ["a"], "2027-01-01");
    expect(q.payments.map((p) => [p.milestone.id, p.amountMinor, p.dueOn])).toEqual([
      ["start", 50_00, "2027-03-01"],
      ["end", 50_00, "2027-03-01"],
    ]);
  });

  it("knows what day it is where the studio works", () => {
    const now = new Date("2027-03-01T17:00:00Z");
    expect(todayIn("Asia/Manila", now)).toBe("2027-03-02");
    expect(todayIn("America/New_York", now)).toBe("2027-03-01");
  });
});
