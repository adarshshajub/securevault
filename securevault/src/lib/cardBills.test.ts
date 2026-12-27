import { describe, expect, it } from "vitest";
import { cardBill, withBillPaid, withBillUnpaid } from "./cardBills";
import { mergeVaults } from "./merge";
import { createEmptyVault, type Card, type Payment } from "../types/vault";

const card: Card = {
  id: "c", name: "Card", bank: "HDFC", cardholder: "", cardNumber: "", expiryMonth: "", expiryYear: "",
  cardType: "Credit", paymentDueDate: "5", updatedAt: "2026-12-20T10:00:00.000Z",
};
const paid = (billMonth: string): Payment => ({ id: `c:${billMonth}`, parentId: "c", billMonth, amount: "100", date: `${billMonth}-03` });
const T0 = "2026-12-27T10:00:00.000Z";
const T1 = "2026-12-27T10:01:00.000Z";
const T2 = "2026-12-27T10:02:00.000Z";

describe("cardBill", () => {
  it("is only for credit cards with a valid due day", () => {
    expect(cardBill({ ...card, cardType: "Debit" }, [])).toBeNull();
    expect(cardBill({ ...card, paymentDueDate: "" }, [])).toBeNull();
    expect(cardBill({ ...card, paymentDueDate: "45" }, [])).toBeNull();
  });

  it("shows the next bill, pending until it is paid", () => {
    expect(cardBill(card, [], "2026-12-27")).toMatchObject({ dueDate: "2027-01-05", payment: null });
    expect(cardBill(card, [], "2027-01-05")).toMatchObject({ dueDate: "2027-01-05", payment: null });
    expect(cardBill(card, [paid("2027-01")], "2027-01-05")!.payment).not.toBeNull();
    // The day after, the next month's bill is pending.
    expect(cardBill(card, [paid("2027-01")], "2027-01-06")).toMatchObject({ dueDate: "2027-02-05", payment: null });
  });

  it("keeps a missed bill until it is paid", () => {
    expect(cardBill(card, [paid("2026-12")], "2027-01-09")).toMatchObject({ dueDate: "2027-01-05", payment: null });
    expect(cardBill({ ...card, amountDue: "500" }, [], "2027-01-09")!.dueDate).toBe("2027-01-05");
    expect(cardBill(card, [paid("2026-12"), paid("2027-01")], "2027-01-09")!.dueDate).toBe("2027-02-05");
  });

  it("does not start a new card as overdue", () => {
    expect(cardBill({ ...card, amountDue: "500" }, [], "2026-12-27")!.dueDate).toBe("2027-01-05");
    expect(cardBill(card, [], "2027-01-09")!.dueDate).toBe("2027-02-05");
  });

  it("uses the last day of shorter months", () => {
    expect(cardBill({ ...card, paymentDueDate: "31" }, [], "2027-02-10")!.dueDate).toBe("2027-02-28");
    expect(cardBill({ ...card, paymentDueDate: "31" }, [], "2027-02-28")!.dueDate).toBe("2027-02-28");
    expect(cardBill({ ...card, paymentDueDate: "31" }, [], "2027-03-01")!.dueDate).toBe("2027-03-31");
  });
});

describe("marking a bill as paid", () => {
  const vault = { ...createEmptyVault(), cards: [{ ...card, amountDue: "12500" }] };

  it("moves the amount to the payment, and undo puts it back", () => {
    const done = withBillPaid(vault, "c", "2027-01", T0);
    expect(done.cards[0].amountDue).toBe("");
    expect(done.payments).toMatchObject([{ billMonth: "2027-01", amount: "12500" }]);

    const undone = withBillUnpaid(done, done.payments[0].id, T1);
    expect(undone.cards[0].amountDue).toBe("12500");
    expect(undone.payments).toHaveLength(0);
  });

  it("does not overwrite a new amount on undo", () => {
    const done = withBillPaid(vault, "c", "2027-01", T0);
    const next = { ...done, cards: [{ ...done.cards[0], amountDue: "900" }] };
    expect(withBillUnpaid(next, "c:2027-01", T1).cards[0].amountDue).toBe("900");
  });

  it("syncs: paid on two devices counts once, and undo and paying again both stick", () => {
    const a = withBillPaid(vault, "c", "2027-01", T0);
    expect(mergeVaults(a, withBillPaid(vault, "c", "2027-01", T1)).payments).toHaveLength(1);
    const undone = withBillUnpaid(a, "c:2027-01", T1);
    expect(mergeVaults(undone, a).payments).toHaveLength(0);
    const again = withBillPaid(undone, "c", "2027-01", T2);
    expect(mergeVaults(undone, again).payments).toHaveLength(1);
  });
});
