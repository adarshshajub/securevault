/**
 * Every vault item carries an `updatedAt` timestamp so two
 * devices can be merged item-by-item during sync.
 */
export interface VaultItemBase {
  id: string;
  updatedAt?: string;
}

export interface Card extends VaultItemBase {
  name: string;
  bank: string;
  cardholder: string;
  cardNumber: string;
  expiryMonth: string;
  expiryYear: string;
  cardType: "Credit" | "Debit";
  creditLimit?: string;
  billingDate?: string;
  paymentDueDate?: string;
  /** Current bill in rupees; cleared when the bill is marked as paid. */
  amountDue?: string;
  notes?: string;
}

export interface BankAccount extends VaultItemBase {
  bank: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  accountType: "Savings" | "Current" | "Other";
  branch?: string;
  upiId?: string;
  notes?: string;
}

/** Net-banking / app / website logins. */
export interface Credential extends VaultItemBase {
  title: string;
  username: string;
  password: string;
  url?: string;
  pin?: string;
  notes?: string;
}

export interface SecureNote extends VaultItemBase {
  title: string;
  content: string;
}

/** A loan repaid in monthly instalments. Amounts are plain numbers as text. */
export interface Emi extends VaultItemBase {
  name: string;
  lender: string;
  loanType: string;
  /** Original loan amount, if known. */
  principal?: string;
  /** Yearly interest rate in percent. */
  interestRate?: string;
  emiAmount: string;
  /** Total number of instalments. */
  months: string;
  /** Due date of the first instalment (YYYY-MM-DD). */
  firstDueDate: string;
  /** Instalments already paid before the loan was added here. */
  paidBefore?: string;
  notes?: string;
}

/** Money lent to someone. */
export interface Loan extends VaultItemBase {
  person: string;
  phone?: string;
  amount: string;
  lentOn: string;
  /** When it should be returned (YYYY-MM-DD). */
  dueDate?: string;
  notes?: string;
}

/**
 * An EMI instalment paid, or a repayment received on a loan. Kept as
 * separate items so payments recorded on two devices both survive a merge.
 */
export interface Payment extends VaultItemBase {
  /** The Emi, Loan or Card this belongs to. */
  parentId: string;
  amount: string;
  /** YYYY-MM-DD */
  date: string;
  /** EMI payments only: which instalment (1-based). */
  instalment?: string;
  /** Card bills only: the month the bill was due, YYYY-MM. */
  billMonth?: string;
  note?: string;
}

/** Records a deletion so sync does not resurrect the item. */
export interface Tombstone {
  id: string;
  deletedAt: string;
}

export interface VaultData {
  version: 1;
  createdAt: string;
  updatedAt: string;
  cards: Card[];
  bankAccounts: BankAccount[];
  credentials: Credential[];
  secureNotes: SecureNote[];
  emis: Emi[];
  loans: Loan[];
  payments: Payment[];
  tombstones: Tombstone[];
  /**
   * Vault Keys replaced by password changes since the last sync (base64).
   * Drive's copy may still use any of them; they are dropped once it is updated.
   */
  retiredVaultKeys?: string[];
}

export type CollectionKey =
  | "cards"
  | "bankAccounts"
  | "credentials"
  | "secureNotes"
  | "emis"
  | "loans"
  | "payments";

export const COLLECTION_KEYS: CollectionKey[] = [
  "cards",
  "bankAccounts",
  "credentials",
  "secureNotes",
  "emis",
  "loans",
  "payments",
];

export function createEmptyVault(): VaultData {
  const now = new Date().toISOString();

  return {
    version: 1,
    createdAt: now,
    updatedAt: now,
    cards: [],
    bankAccounts: [],
    credentials: [],
    secureNotes: [],
    emis: [],
    loans: [],
    payments: [],
    tombstones: [],
  };
}

/**
 * Upgrade vaults saved by older builds (which only had cards
 * and bank accounts) to the current shape.
 */
export function normalizeVault(
  raw: Partial<VaultData>
): VaultData {
  const fallback = raw.updatedAt ?? raw.createdAt ?? new Date(0).toISOString();

  const stamp = <T extends VaultItemBase>(items: T[] | undefined): T[] =>
    (items ?? []).map((item) => ({
      ...item,
      updatedAt: item.updatedAt ?? fallback,
    }));

  return {
    // Keep anything a newer app version added, so syncing never drops it.
    ...raw,
    version: 1,
    createdAt: raw.createdAt ?? fallback,
    updatedAt: fallback,
    cards: stamp(raw.cards),
    bankAccounts: stamp(raw.bankAccounts),
    credentials: stamp(raw.credentials),
    secureNotes: stamp(raw.secureNotes),
    emis: stamp(raw.emis),
    loans: stamp(raw.loans),
    payments: stamp(raw.payments),
    tombstones: raw.tombstones ?? [],
  };
}
