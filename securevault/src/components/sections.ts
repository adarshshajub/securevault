import type {
  BankAccount,
  Card,
  CollectionKey,
  Credential,
  SecureNote,
  VaultData,
} from "../types/vault";
import { formatCardNumber, maskNumber } from "../lib/utils";

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  /** Masked in forms and lists; revealed/copied on demand. */
  secret?: boolean;
  kind?: "text" | "textarea" | "select" | "numeric";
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

export interface SectionDef {
  key: CollectionKey;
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
}

const digits = (max: number) => (v: string) => v.replace(/\D/g, "").slice(0, max);

export const SECTIONS: SectionDef[] = [
  {
    key: "cards",
    title: "Cards",
    singular: "Card",
    icon: "💳",
    hint: "Card numbers are masked by default. CVVs are never stored.",
    fields: [
      { key: "name", label: "Card name", required: true, placeholder: "HDFC Regalia" },
      { key: "bank", label: "Bank", required: true, placeholder: "HDFC Bank" },
      { key: "cardholder", label: "Cardholder" },
      { key: "cardType", label: "Card type", kind: "select", options: ["Credit", "Debit"] },
      {
        key: "cardNumber",
        label: "Card number",
        required: true,
        secret: true,
        kind: "numeric",
        full: true,
        placeholder: "1234 5678 9012 3456",
        parse: digits(19),
        format: formatCardNumber,
        display: (v, revealed) => (revealed ? formatCardNumber(v) : maskNumber(v)),
      },
      { key: "expiryMonth", label: "Expiry month (MM)", required: true, kind: "numeric", placeholder: "08", parse: digits(2) },
      { key: "expiryYear", label: "Expiry year (YY)", required: true, kind: "numeric", placeholder: "29", parse: digits(2) },
      { key: "creditLimit", label: "Credit limit", placeholder: "₹200000" },
      { key: "billingDate", label: "Billing day", kind: "numeric", placeholder: "15", parse: digits(2) },
      { key: "paymentDueDate", label: "Payment due day", kind: "numeric", placeholder: "05", parse: digits(2) },
      { key: "notes", label: "Notes", kind: "textarea", full: true },
    ],
    primary: (i) => i.name,
    secondary: (i) => i.bank,
    meta: (i) => `${i.cardType} • Expires ${i.expiryMonth}/${i.expiryYear}`,
    shownSecrets: ["cardNumber"],
    validate: (f) => {
      if (f.cardNumber.length < 12 || f.cardNumber.length > 19) {
        return "Please enter a valid card number (12–19 digits).";
      }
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
];

export function sectionFor(key: CollectionKey): SectionDef {
  return SECTIONS.find((s) => s.key === key)!;
}

export type AnyItem = Card | BankAccount | Credential | SecureNote;

export function itemsOf(vault: VaultData, key: CollectionKey): AnyItem[] {
  return vault[key];
}
