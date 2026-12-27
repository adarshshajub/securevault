import type {
  BankAccount,
  Card,
  CollectionKey,
  Credential,
  Emi,
  Loan,
  SecureNote,
  VaultData,
} from "../types/vault";
import { hasBills } from "../lib/cardBills";
import { calculateEmi, formatMoney, isDate } from "../lib/money";
import { formatCardNumber, maskNumber } from "../lib/utils";

export interface FieldDef {
  key: string;
  label: string;
  /** Used outside the form (defaults to the label). */
  shortLabel?: string;
  required?: boolean;
  /** Masked in forms and lists; revealed/copied on demand. */
  secret?: boolean;
  kind?: "text" | "textarea" | "select" | "numeric" | "money" | "date";
  options?: string[];
  full?: boolean;
  placeholder?: string;
  /** Clean user input before storing it in the form. */
  parse?: (value: string) => string;
  /** Format the stored value for display in the input. */
  format?: (value: string) => string;
  /** Show the stored value in lists (defaults to the raw value). */
  display?: (value: string, revealed: boolean) => string;
  /** Show a "Generate" button for passwords. */
  generator?: boolean;
}

/** Collections that have their own page (payments live inside their parent). */
export type SectionKey = Exclude<CollectionKey, "payments">;

export interface SectionDef {
  key: SectionKey;
  title: string;
  singular: string;
  icon: string;
  hint: string;
  fields: FieldDef[];
  primary: (item: Record<string, string>) => string;
  secondary: (item: Record<string, string>) => string;
  meta?: (item: Record<string, string>) => string;
  /** Fields listed on the item row as copyable secrets. */
  shownSecrets: string[];
  validate?: (form: Record<string, string>) => string | null;
  /** Fill in derived values just before validation. */
  prepare?: (form: Record<string, string>) => Record<string, string>;
}

const digits = (max: number) => (v: string) => v.replace(/\D/g, "").slice(0, max);

/** Keep digits and one decimal point (at most two decimals). */
const money = (v: string) => {
  const [whole, ...rest] = v.replace(/[^\d.]/g, "").split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
};

export const SECTIONS: SectionDef[] = [
  {
    key: "cards",
    title: "Cards",
    singular: "Card",
    icon: "💳",
    hint: "Card number and expiry are optional. Numbers are masked by default, and CVVs are never stored.",
    fields: [
      { key: "name", label: "Card name", required: true, placeholder: "HDFC Regalia" },
      { key: "bank", label: "Bank", required: true, placeholder: "HDFC Bank" },
      { key: "cardholder", label: "Cardholder" },
      { key: "cardType", label: "Card type", kind: "select", options: ["Credit", "Debit"] },
      {
        key: "cardNumber",
        label: "Card number (optional)",
        shortLabel: "Card number",
        secret: true,
        kind: "numeric",
        full: true,
        placeholder: "1234 5678 9012 3456",
        parse: digits(19),
        format: formatCardNumber,
        display: (v, revealed) => (revealed ? formatCardNumber(v) : maskNumber(v)),
      },
      { key: "expiryMonth", label: "Expiry month (MM, optional)", kind: "numeric", placeholder: "08", parse: digits(2) },
      { key: "expiryYear", label: "Expiry year (YY, optional)", kind: "numeric", placeholder: "29", parse: digits(2) },
      { key: "creditLimit", label: "Credit limit", placeholder: "₹200000" },
      { key: "billingDate", label: "Billing day", kind: "numeric", placeholder: "15", parse: digits(2) },
      { key: "paymentDueDate", label: "Payment due day", kind: "numeric", placeholder: "05", parse: digits(2) },
      { key: "amountDue", label: "Amount due (₹)", kind: "money", placeholder: "12500", parse: money },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.name,
    secondary: (i) => i.bank,
    meta: (i) => [
        i.cardType,
        i.expiryMonth && i.expiryYear && `Expires ${i.expiryMonth}/${i.expiryYear}`,
        // Cards with a due day show it with the bill instead.
        !hasBills(i as unknown as Card) && Number(i.amountDue) > 0 && `${formatMoney(Number(i.amountDue))} due`,
      ]
        .filter(Boolean)
        .join(" • "),
    shownSecrets: ["cardNumber"],
    validate: (f) => {
      if (f.cardNumber && (f.cardNumber.length < 12 || f.cardNumber.length > 19)) {
        return "Please enter a valid card number (12–19 digits), or leave it empty.";
      }
      if (f.amountDue && Number.isNaN(Number(f.amountDue))) return "Please enter a valid amount due, or leave it empty.";
      if (!f.expiryMonth && !f.expiryYear) return null;
      if (!f.expiryMonth || !f.expiryYear) return "Enter both the expiry month and year, or leave both empty.";
      const month = Number(f.expiryMonth);
      if (month < 1 || month > 12) return "Expiry month must be between 01 and 12.";
      return null;
    },
  },
  {
    key: "bankAccounts",
    title: "Bank Accounts",
    singular: "Bank Account",
    icon: "🏦",
    hint: "Account numbers are masked by default.",
    fields: [
      { key: "bank", label: "Bank", required: true, placeholder: "HDFC Bank" },
      { key: "accountHolder", label: "Account holder", required: true },
      {
        key: "accountNumber",
        label: "Account number",
        required: true,
        secret: true,
        kind: "numeric",
        parse: (v) => v.replace(/\s/g, ""),
        display: (v, revealed) => (revealed ? v : maskNumber(v)),
      },
      { key: "ifsc", label: "IFSC", required: true, parse: (v) => v.toUpperCase().replace(/\s/g, "").slice(0, 11) },
      { key: "accountType", label: "Account type", kind: "select", options: ["Savings", "Current", "Other"] },
      { key: "branch", label: "Branch" },
      { key: "upiId", label: "UPI ID", full: true },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.bank,
    secondary: (i) => `${i.accountType} • ${i.accountHolder}`,
    meta: (i) => `IFSC ${i.ifsc}${i.upiId ? ` • UPI ${i.upiId}` : ""}`,
    shownSecrets: ["accountNumber"],
  },
  {
    key: "credentials",
    title: "Banking Logins",
    singular: "Login",
    icon: "🔑",
    hint: "Net-banking, UPI app and other financial logins.",
    fields: [
      { key: "title", label: "Title", required: true, placeholder: "HDFC NetBanking" },
      { key: "url", label: "Website / app", placeholder: "https://netbanking.hdfcbank.com" },
      { key: "username", label: "Customer ID / username", required: true },
      { key: "password", label: "Password", required: true, secret: true, generator: true },
      { key: "pin", label: "PIN / MPIN", secret: true, kind: "numeric", parse: digits(8) },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.title,
    secondary: (i) => i.username,
    meta: (i) => i.url ?? "",
    shownSecrets: ["password", "pin"],
  },
  {
    key: "secureNotes",
    title: "Secure Notes",
    singular: "Note",
    icon: "📝",
    hint: "Anything else confidential: security questions, locker details, nominees…",
    fields: [
      { key: "title", label: "Title", required: true, full: true },
      { key: "content", label: "Content", required: true, kind: "textarea", full: true, secret: true },
    ],
    primary: (i) => i.title,
    secondary: (i) => `${i.content.split("\n").length} line(s)`,
    shownSecrets: ["content"],
  },
  {
    key: "emis",
    title: "EMIs",
    singular: "EMI",
    icon: "📅",
    hint: "Track loan instalments: what is due next and how much is left.",
    fields: [
      { key: "name", label: "What is it for?", required: true, placeholder: "Car loan" },
      { key: "lender", label: "Bank / lender", required: true, placeholder: "HDFC Bank" },
      { key: "loanType", label: "Type", kind: "select", options: ["Home", "Vehicle", "Personal", "Education", "Gold", "Shopping", "Other"] },
      { key: "principal", label: "Loan amount (₹)", kind: "money", placeholder: "500000", parse: money },
      { key: "interestRate", label: "Interest rate (% per year)", kind: "money", placeholder: "9.5", parse: money },
      { key: "months", label: "Number of EMIs (months)", required: true, kind: "numeric", placeholder: "36", parse: digits(3) },
      { key: "emiAmount", label: "EMI per month (₹)", kind: "money", placeholder: "Leave blank to calculate", parse: money },
      { key: "firstDueDate", label: "First EMI date", required: true, kind: "date" },
      { key: "paidBefore", label: "EMIs already paid", kind: "numeric", placeholder: "0", parse: digits(3) },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.name,
    secondary: (i) => `${i.lender} • ${i.loanType}`,
    shownSecrets: [],
    prepare: (f) => {
      if (Number(f.emiAmount) > 0 || !(Number(f.principal) > 0)) return f;
      const emi = calculateEmi(Number(f.principal), Number(f.interestRate) || 0, Number(f.months));
      return { ...f, emiAmount: emi > 0 ? String(emi) : "" };
    },
    validate: (f) => {
      if (!(Number(f.months) >= 1)) return "Number of EMIs must be at least 1.";
      if (!(Number(f.emiAmount) > 0)) return "Enter the EMI per month, or the loan amount so it can be calculated.";
      if (!isDate(f.firstDueDate)) return "Choose a valid first EMI date.";
      if (Number(f.paidBefore) > Number(f.months)) return "EMIs already paid can't be more than the number of EMIs.";
      return null;
    },
  },
  {
    key: "loans",
    title: "Money Lent",
    singular: "Money Lent",
    icon: "🤝",
    hint: "Who owes you money, how much has come back and what is still pending.",
    fields: [
      { key: "person", label: "Given to", required: true, placeholder: "Ravi" },
      { key: "phone", label: "Phone", placeholder: "98765 43210" },
      { key: "amount", label: "Amount (₹)", required: true, kind: "money", placeholder: "10000", parse: money },
      { key: "lentOn", label: "Given on", required: true, kind: "date" },
      { key: "dueDate", label: "Expected back by", kind: "date" },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.person,
    secondary: (i) => i.phone || "Money lent",
    shownSecrets: [],
    validate: (f) => {
      if (!(Number(f.amount) > 0)) return "Enter the amount you gave.";
      if (!isDate(f.lentOn)) return "Choose the date you gave the money.";
      if (f.dueDate && f.dueDate < f.lentOn) return "The return date can't be before the date you gave the money.";
      return null;
    },
  },
];

export function sectionFor(key: SectionKey): SectionDef {
  return SECTIONS.find((s) => s.key === key)!;
}

export type AnyItem = Card | BankAccount | Credential | SecureNote | Emi | Loan;

export function itemsOf(vault: VaultData, key: SectionKey): AnyItem[] {
  return vault[key];
}
