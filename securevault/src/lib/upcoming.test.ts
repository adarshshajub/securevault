import { describe, expect, it } from "vitest";
import { withBillPaid } from "./cardBills";
import { emiPaymentId } from "./money";
import { upcomingPayments } from "./upcoming";
import { createEmptyVault, type Card, type Emi, type VaultData } from "../types/vault";

const TODAY = "2026-12-27";
const card = (id: string, day: string): Card => ({
  id, name: id, bank: "HDFC", cardholder: "", cardNumber: "", expiryMonth: "", expiryYear: "",
  cardType: "Credit", paymentDueDate: day, updatedAt: "2026-12-20T10:00:00.000Z",
});
const emi = (id: string, firstDueDate: string): Emi => ({
  id, name: id, lender: "Bank", loanType: "Vehicle", emiAmount: "1000", months: "12", firstDueDate,
});
const vault = (patch: Partial<VaultData>): VaultData => ({ ...createEmptyVault(), ...patch });
const ids = (v: VaultData, today = TODAY) => upcomingPayments(v, today).map((r) => r.id);

describe("upcomingPayments", () => {
  it("shows card bills and EMIs due within 30 days, soonest first", () => {
    const v = vault({
      cards: [card("jan9", "9"), card("jan5", "5")],
      emis: [emi("in30", "2027-01-26"), emi("in31", "2027-01-27"), emi("late", "2026-12-20")],
    });
    expect(ids(v)).toEqual(["late", "jan5", "jan9", "in30"]);
    expect(ids(v, "2026-12-28")).toContain("in31");
  });

  it("hides a paid card bill until the next one is within 30 days", () => {
    const v = withBillPaid(vault({ cards: [card("c", "5")] }), "c", "2027-01", `${TODAY}T10:00:00.000Z`);
    expect(ids(v)).toEqual([]);
    expect(ids(v, "2027-01-05")).toEqual([]);
    expect(ids(v, "2027-01-06")).toEqual(["c"]);
  });

  it("hides a paid EMI until the next one is within 30 days", () => {
    const v = vault({
      emis: [emi("e", "2027-01-05")],
      payments: [{ id: emiPaymentId("e", 1), parentId: "e", instalment: "1", amount: "1000", date: TODAY }],
    });
    expect(ids(v)).toEqual([]);
    expect(ids(v, "2027-01-06")).toEqual(["e"]);
  });
});
