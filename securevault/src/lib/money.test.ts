import { describe, expect, it } from "vitest";
import { addMonths, calculateEmi, daysBetween, emiPaymentId, emiStatus, isDate, loanStatus } from "./money";
import { mergeVaults } from "./merge";
import { createEmptyVault, normalizeVault, type Emi, type Loan, type Payment } from "../types/vault";

const emi: Emi = {
  id: "e", name: "Car", lender: "Bank", loanType: "Vehicle",
  emiAmount: "1000", months: "12", firstDueDate: "2026-01-31", paidBefore: "2",
};
const emiPaid = (n: number): Payment => ({
  id: emiPaymentId("e", n), parentId: "e", instalment: String(n), amount: "1000", date: "2026-03-31", updatedAt: "2026-03-31",
});
const loan: Loan = { id: "l", person: "Ravi", amount: "100.30", lentOn: "2026-01-01" };
const repaid = (id: string, amount: string): Payment => ({
  id, parentId: "l", amount, date: "2026-02-01", updatedAt: "2026-02-01",
});

describe("dates", () => {
  it("clamps to the end of shorter months without drifting", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2026-11-15", 2)).toBe("2027-01-15");
  });

  it("counts calendar days and rejects impossible dates", () => {
    expect(daysBetween("2026-02-27", "2026-03-01")).toBe(2);
    expect(daysBetween("2026-03-01", "2026-02-27")).toBe(-2);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("")).toBe(false);
  });
});

describe("EMI", () => {
  it("calculates the standard instalment", () => {
    expect(calculateEmi(100000, 12, 12)).toBe(8885);
    expect(calculateEmi(12000, 0, 12)).toBe(1000);
  });

  it("counts earlier and recorded payments and finds the next one due", () => {
    const s = emiStatus(emi, [emiPaid(3)]);
    expect(s).toMatchObject({ paid: 3, remaining: 9, amountLeft: 9000 });
    expect(s.next).toEqual({ instalment: 4, dueDate: "2026-04-30" });
  });

  it("finishes when everything is paid", () => {
    const s = emiStatus({ ...emi, paidBefore: "12" }, []);
    expect(s.next).toBeNull();
    expect(s.amountLeft).toBe(0);
  });

  it("counts an EMI once when both devices mark it paid", () => {
    const side = { ...createEmptyVault(), emis: [emi], payments: [emiPaid(3)] };
    expect(emiStatus(emi, mergeVaults(side, side).payments).paid).toBe(3);
  });
});

describe("money lent", () => {
  it("tracks the balance exactly", () => {
    expect(loanStatus(loan, [repaid("a", "0.10"), repaid("b", "0.20")])).toMatchObject({ returned: 0.3, balance: 100, settled: false });
    expect(loanStatus(loan, [repaid("a", "100.30")]).settled).toBe(true);
  });

  it("keeps repayments recorded on two devices", () => {
    const base = { ...createEmptyVault(), loans: [loan] };
    const merged = mergeVaults({ ...base, payments: [repaid("a", "10")] }, { ...base, payments: [repaid("b", "20")] });
    expect(loanStatus(loan, merged.payments).returned).toBe(30);
  });
});

it("opens vaults saved before the trackers existed", () => {
  const old = normalizeVault({ createdAt: "2026-01-01", updatedAt: "2026-01-01", cards: [] });
  expect(old).toMatchObject({ emis: [], loans: [], payments: [] });
});
