import { describe, expect, it } from "vitest";
import { taskSubjectHref } from "./tasks";

// Where a task's record opens, the ones a rule makes for stock and incomplete orders included (docs/RULES.md).
describe("taskSubjectHref", () => {
  it("opens the record a task is about", () => {
    expect(taskSubjectHref({ subjectType: "ORDER", subjectId: "o1", subjectLabel: "AB12" })).toBe("/admin/orders/o1");
    expect(taskSubjectHref({ subjectType: "PRODUCT", subjectId: "p1", subjectLabel: "Full sleeve & hood" })).toBe("/admin/stock?q=Full%20sleeve%20%26%20hood");
    expect(taskSubjectHref({ subjectType: "LEAD", subjectId: "l1", subjectLabel: "Incomplete order" })).toBe("/admin/orders/incomplete?open=l1");
    expect(taskSubjectHref({ subjectType: null, subjectId: null, subjectLabel: null })).toBeNull();
  });
});
