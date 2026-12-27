import { describe, expect, it } from "vitest";
import { SECTIONS } from "./sections";

const cards = SECTIONS.find((s) => s.key === "cards")!;
const card = { name: "Travel card", bank: "HDFC", cardType: "Credit", cardNumber: "", expiryMonth: "", expiryYear: "" };

describe("cards", () => {
  it("only require a name and bank", () => {
    expect(cards.fields.filter((f) => f.required).map((f) => f.key)).toEqual(["name", "bank"]);
    expect(cards.validate!(card)).toBeNull();
    expect(cards.meta!(card)).toBe("Credit");
  });

  it("show the amount due when there is one", () => {
    expect(cards.meta!({ ...card, amountDue: "12500.5" })).toMatch(/^Credit • ₹\s?12,500\.50? due$/);
    expect(cards.meta!({ ...card, amountDue: "0" })).toBe("Credit");
    expect(cards.validate!({ ...card, amountDue: "." })).toMatch(/valid amount/);
  });

  it("still check a number or expiry that is entered", () => {
    expect(cards.validate!({ ...card, cardNumber: "1234" })).toMatch(/valid card number/);
    expect(cards.validate!({ ...card, expiryMonth: "08" })).toMatch(/both/);
    expect(cards.validate!({ ...card, expiryYear: "29" })).toMatch(/both/);
    expect(cards.validate!({ ...card, expiryMonth: "13", expiryYear: "29" })).toMatch(/between/);

    const full = { ...card, cardNumber: "4111111111111111", expiryMonth: "08", expiryYear: "29" };
    expect(cards.validate!(full)).toBeNull();
    expect(cards.meta!(full)).toBe("Credit • Expires 08/29");
  });
});
