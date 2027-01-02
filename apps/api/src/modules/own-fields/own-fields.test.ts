import { describe, expect, it } from "vitest";
import { mergeOwnFields, offeredOwnFields, orderListQuerySchema, ownFieldText, parseOwnFieldValue, readNewOrderFields, readOwnFieldFilter, type OwnField } from "@clothing-brand/shared";

const field = (id: string, name: string, more: Partial<OwnField> = {}): OwnField => ({ id: `fld_${id}`, name, type: "text", place: "orders", choices: [], inList: false, newOrder: "no", onPacking: false, onInvoice: false, hidden: false, ...more });
const choice = (id: string, label: string, hidden = false) => ({ id: `opt_${id}`, label, hidden });

describe("the store's own fields", () => {
  it("keeps a field and a choice the edit left out, switched off", () => {
    const wrap = field("wrap01", "Wrap", { type: "choice", choices: [choice("red001", "Red"), choice("blue01", "Blue")] });
    const note = field("note01", "Gift note");
    expect(mergeOwnFields([wrap, note], [{ ...wrap, name: " Gift   wrap ", choices: [choice("blue01", "Blue")] }])).toEqual({
      fields: [{ ...wrap, name: "Gift wrap", choices: [choice("blue01", "Blue"), choice("red001", "Red", true)] }, { ...note, hidden: true }],
    });
  });

  it("refuses a changed kind, twins, and a choice field without choices", () => {
    const note = field("note01", "Gift note");
    expect(mergeOwnFields([note], [{ ...note, type: "number" }])).toHaveProperty("problem", expect.stringContaining("can't change"));
    expect(mergeOwnFields([note], [{ ...note, place: "customers" }])).toHaveProperty("problem");
    expect(mergeOwnFields([], [note, field("note02", "gift  NOTE")])).toHaveProperty("problem", '"gift NOTE" is in the list twice');
    // the same name on orders and on customers is two different fields
    expect(mergeOwnFields([], [note, field("note02", "Gift note", { place: "customers" })])).toHaveProperty("fields");
    expect(mergeOwnFields([], [field("wrap01", "Wrap", { type: "choice" })])).toHaveProperty("problem", expect.stringContaining("at least one choice"));
    expect(mergeOwnFields([], [field("wrap01", "Wrap", { type: "choice", choices: [choice("aaaaaa", "Red"), choice("bbbbbb", "red ")] })])).toHaveProperty("problem");
  });

  it("keeps a supplier's or an employee's field off lists, New order and papers, which only the others have", () => {
    for (const place of ["suppliers", "employees"] as const) {
      const asked = field("note01", "Shop name", { place, inList: true, newOrder: "must", onPacking: true, onInvoice: true });
      expect(mergeOwnFields([], [asked])).toEqual({ fields: [{ ...asked, inList: false, newOrder: "no", onPacking: false, onInvoice: false }] });
    }
  });

  it("offers only what is switched on, where it belongs", () => {
    const fields = [field("aaaaaa", "One"), field("bbbbbb", "Two", { hidden: true }), field("cccccc", "Three", { place: "customers" })];
    expect(offeredOwnFields(fields, "orders").map((f) => f.name)).toEqual(["One"]);
  });

  it("stores each kind one way and refuses what doesn't fit", () => {
    const parse = (type: OwnField["type"], raw: string | null, kept?: string) => parseOwnFieldValue({ type, choices: [choice("red001", "Red"), choice("old001", "Old", true)] }, raw, kept);
    expect(parse("text", "  hello ")).toEqual({ value: "hello" });
    expect(parse("text", " ")).toEqual({ value: null });
    expect(parse("text", "x".repeat(301))).toHaveProperty("problem");
    expect(parse("number", "1,250.50")).toEqual({ value: "1250.5" });
    expect(parse("number", "12kg")).toHaveProperty("problem");
    expect(parse("date", "2027-02-28")).toEqual({ value: "2027-02-28" });
    expect(parse("date", "2027-02-30")).toHaveProperty("problem");
    expect(parse("yesno", "yes")).toEqual({ value: "yes" });
    expect(parse("yesno", "maybe")).toHaveProperty("problem");
    expect(parse("choice", "opt_red001")).toEqual({ value: "opt_red001" });
    expect(parse("choice", "opt_old001")).toHaveProperty("problem");
    // what it already holds may stay
    expect(parse("choice", "opt_old001", "opt_old001")).toEqual({ value: "opt_old001" });
  });

  it("reads a value back in words", () => {
    const text = (type: OwnField["type"], v: string) => ownFieldText({ type, choices: [choice("old001", "Old", true)] }, v);
    expect([text("number", "1250.5"), text("date", "2027-01-05"), text("yesno", "no"), text("choice", "opt_old001")]).toEqual(["1,250.5", "5 Jan 2027", "No", "Old"]);
  });

  it("asks on New order and prints only for orders; an older saved list has neither", () => {
    const customer = field("cccccc", "Birthday", { place: "customers", newOrder: "must", onPacking: true });
    const { newOrder: _n, onPacking: _p, ...older } = field("aaaaaa", "Gift note");
    expect(mergeOwnFields([], [customer, older as OwnField])).toEqual({ fields: [{ ...customer, newOrder: "no", onPacking: false }, field("aaaaaa", "Gift note")] });
  });

  it("reads what New order filled in, and says which field is missing or wrong", () => {
    const fields = [field("aaaaaa", "Gift note", { newOrder: "ask" }), field("bbbbbb", "Pieces", { type: "number", newOrder: "must" }), field("cccccc", "Birthday", { place: "customers" }), field("dddddd", "Old", { hidden: true, newOrder: "must" })];
    expect(readNewOrderFields(fields, { fld_aaaaaa: " ", fld_bbbbbb: "1,200" })).toEqual({ values: { fld_bbbbbb: "1200" } });
    expect(readNewOrderFields(fields)).toEqual({ problem: "Fill in Pieces", fieldId: "fld_bbbbbb" });
    expect(readNewOrderFields(fields, { fld_bbbbbb: "two" })).toMatchObject({ fieldId: "fld_bbbbbb" });
    for (const id of ["fld_cccccc", "fld_dddddd"]) expect(readNewOrderFields(fields, { fld_bbbbbb: "1", [id]: "x" })).toMatchObject({ fieldId: id });
  });

  it("a list filter is a field, or a field and a value", () => {
    expect(readOwnFieldFilter("fld_note01")).toEqual({ id: "fld_note01", value: "" });
    expect(readOwnFieldFilter("fld_note01~a~b")).toEqual({ id: "fld_note01", value: "a~b" });
    expect(orderListQuerySchema.safeParse({ ownField: "note" }).success).toBe(false);
  });
});
