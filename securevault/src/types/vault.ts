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
  tombstones: Tombstone[];
}

export type CollectionKey =
  | "cards"
  | "bankAccounts"
  | "credentials"
  | "secureNotes";

export const COLLECTION_KEYS: CollectionKey[] = [
  "cards",
  "bankAccounts",
  "credentials",
  "secureNotes",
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
    version: 1,
    createdAt: raw.createdAt ?? fallback,
    updatedAt: fallback,
    cards: stamp(raw.cards),
    bankAccounts: stamp(raw.bankAccounts),
    credentials: stamp(raw.credentials),
    secureNotes: stamp(raw.secureNotes),
    tombstones: raw.tombstones ?? [],
  };
}
