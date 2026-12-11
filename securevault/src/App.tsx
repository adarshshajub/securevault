import {
  useEffect,
  useState,
} from "react";

import "./App.css";

import {
  generateVaultKey,
  createVaultEncryption,
  unwrapVaultKey,
  decryptVaultData,
  buildEncryptedVault,
  type EncryptedVault,
} from "./crypto/vaultCrypto";

import {
  loadEncryptedVault,
  saveEncryptedVault,
} from "./storage/vaultStorage";

import type {
  VaultData,
  Card,
  BankAccount,
} from "./types/vault";

type AutoLockMinutes =
  | 1
  | 5
  | 10
  | 15
  | 30;

type View =
  | "dashboard"
  | "cards"
  | "accounts";

type CardForm = {
  name: string;
  bank: string;
  cardholder: string;
  cardNumber: string;
  expiryMonth: string;
  expiryYear: string;
  cardType: "Credit" | "Debit";
  creditLimit: string;
  billingDate: string;
  paymentDueDate: string;
  notes: string;
};

type AccountForm = {
  bank: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  accountType: "Savings" | "Current" | "Other";
  branch: string;
  upiId: string;
  notes: string;
};

function createEmptyVault(): VaultData {
  const now = new Date().toISOString();

  return {
    version: 1,
    createdAt: now,
    updatedAt: now,
    cards: [],
    bankAccounts: [],
  };
}

const emptyCardForm: CardForm = {
  name: "",
  bank: "",
  cardholder: "",
  cardNumber: "",
  expiryMonth: "",
  expiryYear: "",
  cardType: "Credit",
  creditLimit: "",
  billingDate: "",
  paymentDueDate: "",
  notes: "",
};

const emptyAccountForm: AccountForm = {
  bank: "",
  accountHolder: "",
  accountNumber: "",
  ifsc: "",
  accountType: "Savings",
  branch: "",
  upiId: "",
  notes: "",
};

function maskNumber(
  value: string,
  visibleDigits = 4
): string {
  const cleaned = value.replace(/\s/g, "");

  if (cleaned.length <= visibleDigits) {
    return cleaned;
  }

  return (
    "•".repeat(
      Math.max(
        0,
        cleaned.length - visibleDigits
      )
    ) +
    cleaned.slice(-visibleDigits)
  );
}

function formatCardNumber(
  value: string
): string {
  const cleaned = value.replace(/\D/g, "");

  return cleaned
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

function App() {
  const [
    encryptedVault,
    setEncryptedVault,
  ] = useState<EncryptedVault | null>(
    null
  );

  const [vault, setVault] =
    useState<VaultData | null>(null);

  const [vaultKey, setVaultKey] =
    useState<CryptoKey | null>(null);

  const [password, setPassword] =
    useState("");

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [error, setError] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  const [view, setView] =
    useState<View>("dashboard");

  const [
    autoLockMinutes,
    setAutoLockMinutes,
  ] = useState<AutoLockMinutes>(5);

  const [
    securityView,
    setSecurityView,
  ] = useState(false);

  const [showCardForm, setShowCardForm] =
    useState(false);

  const [showAccountForm, setShowAccountForm] =
    useState(false);

  const [editingCardId, setEditingCardId] =
    useState<string | null>(null);

  const [
    editingAccountId,
    setEditingAccountId,
  ] = useState<string | null>(null);

  const [visibleCards, setVisibleCards] =
    useState<Set<string>>(
      new Set()
    );

  const [
    visibleAccounts,
    setVisibleAccounts,
  ] = useState<Set<string>>(
    new Set()
  );

  const [cardForm, setCardForm] =
    useState<CardForm>(
      emptyCardForm
    );

  const [accountForm, setAccountForm] =
    useState<AccountForm>(
      emptyAccountForm
    );

  useEffect(() => {
    async function loadVault() {
      try {
        const existing =
          await loadEncryptedVault();

        setEncryptedVault(existing);
      } catch (err) {
        console.error(err);

        setError(
          "Unable to load the local vault."
        );
      }
    }

    loadVault();
  }, []);

  useEffect(() => {
  if (!vault || !vaultKey) {
    return;
  }

  let timeoutId: ReturnType<typeof setTimeout>;

  const resetTimer = () => {
    clearTimeout(timeoutId);

    timeoutId = setTimeout(() => {
      lockVault();
    }, autoLockMinutes * 60 * 1000);
  };

  const activityEvents = [
    "mousemove",
    "mousedown",
    "keydown",
    "touchstart",
    "scroll",
  ];

  activityEvents.forEach((event) => {
    window.addEventListener(
      event,
      resetTimer,
      { passive: true }
    );
  });

  resetTimer();

  return () => {
    clearTimeout(timeoutId);

    activityEvents.forEach((event) => {
      window.removeEventListener(
        event,
        resetTimer
      );
    });
  };
}, [
  vault,
  vaultKey,
  autoLockMinutes,
]);

useEffect(() => {
  if (!vault || !vaultKey) {
    return;
  }

  const handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      lockVault();
    }
  };

  document.addEventListener(
    "visibilitychange",
    handleVisibilityChange
  );

  return () => {
    document.removeEventListener(
      "visibilitychange",
      handleVisibilityChange
    );
  };
}, [vault, vaultKey]);

  async function createVault() {
    setError("");

    if (password.length < 12) {
      setError(
        "Use a master password with at least 12 characters."
      );
      return;
    }

    if (
      password !==
      confirmPassword
    ) {
      setError(
        "Passwords do not match."
      );
      return;
    }

    try {
      setLoading(true);

      const newVault =
        createEmptyVault();

      const newVaultKey =
        await generateVaultKey();

      const encryptionMetadata =
        await createVaultEncryption(
          password,
          newVaultKey
        );

      const encrypted =
        await buildEncryptedVault(
          newVault,
          newVaultKey,
          encryptionMetadata
        );

      await saveEncryptedVault(
        encrypted
      );

      setEncryptedVault(
        encrypted
      );

      setVault(
        newVault
      );

      setVaultKey(
        newVaultKey
      );

      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      console.error(err);

      setError(
        "Unable to create the vault."
      );
    } finally {
      setLoading(false);
    }
  }

  function lockVault() {
  setVault(null);
  setVaultKey(null);

  setPassword("");
  setConfirmPassword("");

  setVisibleCards(new Set());
  setVisibleAccounts(new Set());

  setSecurityView(false);
  setView("dashboard");

  setError("");
}

  async function unlockVault() {
    setError("");

    if (!encryptedVault) {
      return;
    }

    try {
      setLoading(true);

      const unlockedVaultKey =
        await unwrapVaultKey(
          encryptedVault,
          password
        );

      const decrypted =
        await decryptVaultData(
          encryptedVault,
          unlockedVaultKey
        );

      setVaultKey(
        unlockedVaultKey
      );

      setVault(
        decrypted
      );

      setPassword("");
    } catch (err) {
      console.error(err);

      setError(
        "Incorrect password or corrupted vault."
      );
    } finally {
      setLoading(false);
    }
  }

  async function saveVault(
    updatedVault: VaultData
  ) {
    if (
      !vaultKey ||
      !encryptedVault
    ) {
      throw new Error(
        "Vault is locked."
      );
    }

    const encrypted =
      await buildEncryptedVault(
        updatedVault,
        vaultKey,
        {
          kdf: encryptedVault.kdf,
          keyEncryption:
            encryptedVault.keyEncryption,
        }
      );

    await saveEncryptedVault(
      encrypted
    );

    setEncryptedVault(
      encrypted
    );

    setVault(
      updatedVault
    );
  }

  function resetCardForm() {
    setCardForm(
      emptyCardForm
    );

    setEditingCardId(null);
    setShowCardForm(false);
  }

  function resetAccountForm() {
    setAccountForm(
      emptyAccountForm
    );

    setEditingAccountId(null);
    setShowAccountForm(false);
  }

  async function saveCard() {
    setError("");

    if (!vault || !vaultKey) {
      setError(
        "Vault is locked."
      );
      return;
    }

    if (
      !cardForm.name ||
      !cardForm.bank ||
      !cardForm.cardNumber ||
      !cardForm.expiryMonth ||
      !cardForm.expiryYear
    ) {
      setError(
        "Please complete all required card fields."
      );
      return;
    }

    const cleanNumber =
      cardForm.cardNumber.replace(
        /\s/g,
        ""
      );

    if (
      cleanNumber.length < 12 ||
      cleanNumber.length > 19
    ) {
      setError(
        "Please enter a valid card number."
      );
      return;
    }

    try {
      setLoading(true);

      let updatedCards: Card[];

      if (editingCardId) {
        updatedCards =
          vault.cards.map(
            (card) =>
              card.id ===
              editingCardId
                ? {
                    ...card,
                    name:
                      cardForm.name,
                    bank:
                      cardForm.bank,
                    cardholder:
                      cardForm.cardholder,
                    cardNumber:
                      cleanNumber,
                    expiryMonth:
                      cardForm.expiryMonth,
                    expiryYear:
                      cardForm.expiryYear,
                    cardType:
                      cardForm.cardType,
                    creditLimit:
                      cardForm.creditLimit,
                    billingDate:
                      cardForm.billingDate,
                    paymentDueDate:
                      cardForm.paymentDueDate,
                    notes:
                      cardForm.notes,
                  }
                : card
          );
      } else {
        const newCard: Card = {
          id:
            crypto.randomUUID(),

          name:
            cardForm.name,

          bank:
            cardForm.bank,

          cardholder:
            cardForm.cardholder,

          cardNumber:
            cleanNumber,

          expiryMonth:
            cardForm.expiryMonth,

          expiryYear:
            cardForm.expiryYear,

          cardType:
            cardForm.cardType,

          creditLimit:
            cardForm.creditLimit,

          billingDate:
            cardForm.billingDate,

          paymentDueDate:
            cardForm.paymentDueDate,

          notes:
            cardForm.notes,
        };

        updatedCards = [
          ...vault.cards,
          newCard,
        ];
      }

      await saveVault({
        ...vault,
        cards:
          updatedCards,
        updatedAt:
          new Date().toISOString(),
      });

      resetCardForm();

      setView("cards");
    } catch (err) {
      console.error(err);

      setError(
        "Unable to save the card."
      );
    } finally {
      setLoading(false);
    }
  }

  async function deleteCard(
    id: string
  ) {
    if (!vault) {
      return;
    }

    const confirmed =
      window.confirm(
        "Delete this card permanently?"
      );

    if (!confirmed) {
      return;
    }

    try {
      setLoading(true);

      const updatedCards =
        vault.cards.filter(
          (card) =>
            card.id !== id
        );

      await saveVault({
        ...vault,
        cards:
          updatedCards,
        updatedAt:
          new Date().toISOString(),
      });
    } catch (err) {
      console.error(err);

      setError(
        "Unable to delete the card."
      );
    } finally {
      setLoading(false);
    }
  }

  function editCard(
    card: Card
  ) {
    setEditingCardId(
      card.id
    );

    setCardForm({
      name: card.name,
      bank: card.bank,
      cardholder:
        card.cardholder,
      cardNumber:
        card.cardNumber,
      expiryMonth:
        card.expiryMonth,
      expiryYear:
        card.expiryYear,
      cardType:
        card.cardType,
      creditLimit:
        card.creditLimit ??
        "",
      billingDate:
        card.billingDate ??
        "",
      paymentDueDate:
        card.paymentDueDate ??
        "",
      notes:
        card.notes ??
        "",
    });

    setShowCardForm(true);
  }

  async function saveBankAccount() {
    setError("");

    if (!vault || !vaultKey) {
      setError(
        "Vault is locked."
      );
      return;
    }

    if (
      !accountForm.bank ||
      !accountForm.accountHolder ||
      !accountForm.accountNumber ||
      !accountForm.ifsc
    ) {
      setError(
        "Please complete all required bank account fields."
      );
      return;
    }

    try {
      setLoading(true);

      let updatedAccounts: BankAccount[];

      if (editingAccountId) {
        updatedAccounts =
          vault.bankAccounts.map(
            (account) =>
              account.id ===
              editingAccountId
                ? {
                    ...account,
                    bank:
                      accountForm.bank,
                    accountHolder:
                      accountForm.accountHolder,
                    accountNumber:
                      accountForm.accountNumber,
                    ifsc:
                      accountForm.ifsc.toUpperCase(),
                    accountType:
                      accountForm.accountType,
                    branch:
                      accountForm.branch,
                    upiId:
                      accountForm.upiId,
                    notes:
                      accountForm.notes,
                  }
                : account
          );
      } else {
        const newAccount: BankAccount =
          {
            id:
              crypto.randomUUID(),

            bank:
              accountForm.bank,

            accountHolder:
              accountForm.accountHolder,

            accountNumber:
              accountForm.accountNumber,

            ifsc:
              accountForm.ifsc.toUpperCase(),

            accountType:
              accountForm.accountType,

            branch:
              accountForm.branch,

            upiId:
              accountForm.upiId,

            notes:
              accountForm.notes,
          };

        updatedAccounts = [
          ...vault.bankAccounts,
          newAccount,
        ];
      }

      await saveVault({
        ...vault,
        bankAccounts:
          updatedAccounts,
        updatedAt:
          new Date().toISOString(),
      });

      resetAccountForm();

      setView(
        "accounts"
      );
    } catch (err) {
      console.error(err);

      setError(
        "Unable to save the bank account."
      );
    } finally {
      setLoading(false);
    }
  }

  async function deleteBankAccount(
    id: string
  ) {
    if (!vault) {
      return;
    }

    const confirmed =
      window.confirm(
        "Delete this bank account permanently?"
      );

    if (!confirmed) {
      return;
    }

    try {
      setLoading(true);

      const updatedAccounts =
        vault.bankAccounts.filter(
          (account) =>
            account.id !== id
        );

      await saveVault({
        ...vault,
        bankAccounts:
          updatedAccounts,
        updatedAt:
          new Date().toISOString(),
      });
    } catch (err) {
      console.error(err);

      setError(
        "Unable to delete the bank account."
      );
    } finally {
      setLoading(false);
    }
  }

  function editBankAccount(
    account: BankAccount
  ) {
    setEditingAccountId(
      account.id
    );

    setAccountForm({
      bank: account.bank,
      accountHolder:
        account.accountHolder,
      accountNumber:
        account.accountNumber,
      ifsc:
        account.ifsc,
      accountType:
        account.accountType,
      branch:
        account.branch ??
        "",
      upiId:
        account.upiId ??
        "",
      notes:
        account.notes ??
        "",
    });

    setShowAccountForm(
      true
    );
  }

  function toggleCardVisibility(
    id: string
  ) {
    setVisibleCards(
      (current) => {
        const next =
          new Set(current);

        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }

        return next;
      }
    );
  }

  function toggleAccountVisibility(
    id: string
  ) {
    setVisibleAccounts(
      (current) => {
        const next =
          new Set(current);

        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }

        return next;
      }
    );
  }

  if (!encryptedVault) {
    return (
      <main className="auth-container">
        <div className="auth-card">
          <div className="logo">
            🔐
          </div>

          <h1>
            SecureVault
          </h1>

          <p>
            Create your encrypted
            local vault
          </p>

          <label>
            Master Password
          </label>

          <input
            type="password"
            value={password}
            onChange={(e) =>
              setPassword(
                e.target.value
              )
            }
            placeholder="Minimum 12 characters"
          />

          <label>
            Confirm Password
          </label>

          <input
            type="password"
            value={
              confirmPassword
            }
            onChange={(e) =>
              setConfirmPassword(
                e.target.value
              )
            }
            placeholder="Confirm password"
          />

          <button
            className="primary-button"
            onClick={
              createVault
            }
            disabled={loading}
          >
            {loading
              ? "Creating..."
              : "Create Secure Vault"}
          </button>

          {error && (
            <div className="error">
              {error}
            </div>
          )}

          <div className="security-note">
            🔒 Your vault is stored
            locally and encrypted.
          </div>
        </div>
      </main>
    );
  }

  if (!vault) {
    return (
      <main className="auth-container">
        <div className="auth-card">
          <div className="logo">
            🔐
          </div>

          <h1>
            SecureVault
          </h1>

          <p>
            Enter your master
            password to unlock
          </p>

          <label>
            Master Password
          </label>

          <input
            type="password"
            value={password}
            onChange={(e) =>
              setPassword(
                e.target.value
              )
            }
            onKeyDown={(e) => {
              if (
                e.key ===
                "Enter"
              ) {
                unlockVault();
              }
            }}
            autoFocus
          />

          <button
            className="primary-button"
            onClick={
              unlockVault
            }
            disabled={loading}
          >
            {loading
              ? "Unlocking..."
              : "Unlock Vault"}
          </button>

          {error && (
            <div className="error">
              {error}
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          🔐
          <span>
            SecureVault
          </span>
        </div>

        <nav>
          <button
            className={
              !securityView &&
              view === "dashboard"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setSecurityView(false);
              setView("dashboard");
            }}
          >
            🏠 Dashboard
          </button>

          <button
            className={
              !securityView &&
              view === "cards"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setSecurityView(false);
              setView("cards");
            }}
          >
            💳 Cards
            <span>
              {vault.cards.length}
            </span>
          </button>

          <button
            className={
              !securityView &&
              view === "accounts"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setSecurityView(false);
              setView("accounts");
            }}
          >
            🏦 Bank Accounts
            <span>
              {
                vault
                  .bankAccounts
                  .length
              }
            </span>
          </button>
          <button
            className={
              securityView
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setSecurityView(true);
              setView("dashboard");
            }}
          >
            ⚙️ Security
          </button>
        </nav>

        <button
          className="lock-button"
          onClick={
            lockVault
          }
        >
          🔒 Lock Vault
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>
              {securityView
                ? "Security"
                : view === "dashboard"
                ? "Dashboard"
                : view === "cards"
                ? "Cards"
                : "Bank Accounts"}
            </h1>

            <p>
              Your information is
              stored locally and
              encrypted.
            </p>
          </div>

          <button
            className="lock-small"
            onClick={
              lockVault
            }
          >
            🔒 Lock
          </button>
        </header>

        {error && (
          <div className="error-banner">
            {error}
          </div>
        )}

        {securityView && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>
                    Security Settings
                  </h2>

                  <p>
                    Control how SecureVault
                    protects your unlocked session.
                  </p>
                </div>
              </div>

              <div className="security-settings">
                <div className="setting-row">
                  <div>
                    <strong>
                      Auto-lock
                    </strong>

                    <p>
                      Automatically lock the vault
                      after a period of inactivity.
                    </p>
                  </div>

                  <select
                    value={autoLockMinutes}
                    onChange={(e) =>
                      setAutoLockMinutes(
                        Number(
                          e.target.value
                        ) as AutoLockMinutes
                      )
                    }
                  >
                    <option value={1}>
                      1 minute
                    </option>

                    <option value={5}>
                      5 minutes
                    </option>

                    <option value={10}>
                      10 minutes
                    </option>

                    <option value={15}>
                      15 minutes
                    </option>

                    <option value={30}>
                      30 minutes
                    </option>
                  </select>
                </div>

                <div className="setting-row">
                  <div>
                    <strong>
                      Lock when tab is hidden
                    </strong>

                    <p>
                      SecureVault locks immediately
                      when you switch away from this
                      browser tab.
                    </p>
                  </div>

                  <span className="enabled-badge">
                    Enabled
                  </span>
                </div>

                <div className="setting-row">
                  <div>
                    <strong>
                      Current session
                    </strong>

                    <p>
                      Your Vault Key is currently
                      held only in application memory.
                    </p>
                  </div>

                  <span className="enabled-badge">
                    Protected
                  </span>
                </div>

                <div className="security-warning">
                  <strong>
                    🔐 Security reminder
                  </strong>

                  <p>
                    Never share your master password.
                    SecureVault does not store your
                    master password.
                  </p>
                </div>

                <button
                  className="primary-button"
                  onClick={lockVault}
                >
                  🔒 Lock Vault Now
                </button>
              </div>
            </section>
          )}

        {!securityView && view ===
          "dashboard" && (
          <>
            <div className="stats-grid">
              <div
                className="stat-card"
                onClick={() =>
                  setView(
                    "cards"
                  )
                }
              >
                <div className="stat-icon">
                  💳
                </div>

                <div>
                  <strong>
                    {
                      vault
                        .cards
                        .length
                    }
                  </strong>

                  <span>
                    Cards
                  </span>
                </div>
              </div>

              <div
                className="stat-card"
                onClick={() =>
                  setView(
                    "accounts"
                  )
                }
              >
                <div className="stat-icon">
                  🏦
                </div>

                <div>
                  <strong>
                    {
                      vault
                        .bankAccounts
                        .length
                    }
                  </strong>

                  <span>
                    Bank Accounts
                  </span>
                </div>
              </div>
            </div>

            <div className="dashboard-grid">
              <section className="panel">
                <div className="panel-header">
                  <h2>
                    Recent Cards
                  </h2>

                  <button
                    onClick={() =>
                      setView(
                        "cards"
                      )
                    }
                  >
                    View All
                  </button>
                </div>

                {vault.cards
                  .slice(-3)
                  .reverse()
                  .map(
                    (card) => (
                      <div
                        className="mini-item"
                        key={
                          card.id
                        }
                      >
                        <div className="mini-icon">
                          💳
                        </div>

                        <div>
                          <strong>
                            {
                              card.name
                            }
                          </strong>

                          <span>
                            {
                              card.bank
                            }
                          </span>
                        </div>

                        <span>
                          ••••
                          {" "}
                          {
                            card
                              .cardNumber
                              .slice(
                                -4
                              )
                          }
                        </span>
                      </div>
                    )
                  )}

                {vault.cards
                  .length ===
                  0 && (
                  <div className="empty">
                    No cards added
                    yet.
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h2>
                    Recent Bank
                    Accounts
                  </h2>

                  <button
                    onClick={() =>
                      setView(
                        "accounts"
                      )
                    }
                  >
                    View All
                  </button>
                </div>

                {vault
                  .bankAccounts
                  .slice(-3)
                  .reverse()
                  .map(
                    (account) => (
                      <div
                        className="mini-item"
                        key={
                          account.id
                        }
                      >
                        <div className="mini-icon">
                          🏦
                        </div>

                        <div>
                          <strong>
                            {
                              account
                                .bank
                            }
                          </strong>

                          <span>
                            {
                              account
                                .accountType
                            }
                          </span>
                        </div>

                        <span>
                          ••••
                          {" "}
                          {
                            account
                              .accountNumber
                              .slice(
                                -4
                              )
                          }
                        </span>
                      </div>
                    )
                  )}

                {vault
                  .bankAccounts
                  .length ===
                  0 && (
                  <div className="empty">
                    No bank
                    accounts added
                    yet.
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {!securityView && view ===
          "cards" && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>
                  Your Cards
                </h2>

                <p>
                  Card numbers are
                  masked by default.
                </p>
              </div>

              <button
                className="primary-button"
                onClick={() => {
                  resetCardForm();
                  setShowCardForm(
                    true
                  );
                }}
              >
                + Add Card
              </button>
            </div>

            {showCardForm && (
              <div className="form-panel">
                <h3>
                  {editingCardId
                    ? "Edit Card"
                    : "Add Card"}
                </h3>

                <div className="form-grid">
                  <div>
                    <label>
                      Card Name *
                    </label>

                    <input
                      value={
                        cardForm.name
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            name:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="HDFC Regalia"
                    />
                  </div>

                  <div>
                    <label>
                      Bank *
                    </label>

                    <input
                      value={
                        cardForm.bank
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            bank:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="HDFC Bank"
                    />
                  </div>

                  <div>
                    <label>
                      Cardholder
                    </label>

                    <input
                      value={
                        cardForm.cardholder
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            cardholder:
                              e.target
                                .value,
                          }
                        )
                      }
                    />
                  </div>

                  <div>
                    <label>
                      Card Type
                    </label>

                    <select
                      value={
                        cardForm.cardType
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            cardType:
                              e.target
                                .value as
                                | "Credit"
                                | "Debit",
                          }
                        )
                      }
                    >
                      <option value="Credit">
                        Credit
                      </option>

                      <option value="Debit">
                        Debit
                      </option>
                    </select>
                  </div>

                  <div className="full">
                    <label>
                      Card Number *
                    </label>

                    <input
                      value={formatCardNumber(
                        cardForm.cardNumber
                      )}
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            cardNumber:
                              e.target
                                .value
                                .replace(
                                  /\D/g,
                                  ""
                                ),
                          }
                        )
                      }
                      inputMode="numeric"
                      placeholder="1234 5678 9012 3456"
                      maxLength={23}
                    />
                  </div>

                  <div>
                    <label>
                      Expiry Month *
                    </label>

                    <input
                      value={
                        cardForm.expiryMonth
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            expiryMonth:
                              e.target
                                .value
                                .replace(
                                  /\D/g,
                                  ""
                                )
                                .slice(
                                  0,
                                  2
                                ),
                          }
                        )
                      }
                      inputMode="numeric"
                      placeholder="08"
                    />
                  </div>

                  <div>
                    <label>
                      Expiry Year *
                    </label>

                    <input
                      value={
                        cardForm.expiryYear
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            expiryYear:
                              e.target
                                .value
                                .replace(
                                  /\D/g,
                                  ""
                                )
                                .slice(
                                  0,
                                  2
                                ),
                          }
                        )
                      }
                      inputMode="numeric"
                      placeholder="29"
                    />
                  </div>

                  <div>
                    <label>
                      Credit Limit
                    </label>

                    <input
                      value={
                        cardForm.creditLimit
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            creditLimit:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="₹200000"
                    />
                  </div>

                  <div>
                    <label>
                      Billing Date
                    </label>

                    <input
                      value={
                        cardForm.billingDate
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            billingDate:
                              e.target
                                .value,
                          }
                        )
                      }
                      inputMode="numeric"
                      placeholder="15"
                    />
                  </div>

                  <div>
                    <label>
                      Payment Due Date
                    </label>

                    <input
                      value={
                        cardForm.paymentDueDate
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            paymentDueDate:
                              e.target
                                .value,
                          }
                        )
                      }
                      inputMode="numeric"
                      placeholder="05"
                    />
                  </div>

                  <div className="full">
                    <label>
                      Notes
                    </label>

                    <textarea
                      value={
                        cardForm.notes
                      }
                      onChange={(e) =>
                        setCardForm(
                          {
                            ...cardForm,
                            notes:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="Optional notes"
                    />
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    onClick={
                      resetCardForm
                    }
                  >
                    Cancel
                  </button>

                  <button
                    className="primary-button"
                    onClick={
                      saveCard
                    }
                    disabled={
                      loading
                    }
                  >
                    {loading
                      ? "Saving..."
                      : editingCardId
                      ? "Update Card"
                      : "Save Card"}
                  </button>
                </div>
              </div>
            )}

            <div className="items">
              {vault.cards.map(
                (card) => {
                  const visible =
                    visibleCards.has(
                      card.id
                    );

                  return (
                    <div
                      className="vault-item"
                      key={
                        card.id
                      }
                    >
                      <div className="item-icon">
                        💳
                      </div>

                      <div className="item-main">
                        <h3>
                          {
                            card.name
                          }
                        </h3>

                        <span>
                          {
                            card.bank
                          }
                        </span>

                        <div className="sensitive-value">
                          {visible
                            ? formatCardNumber(
                                card.cardNumber
                              )
                            : maskNumber(
                                card.cardNumber
                              )}

                          <button
                            className="icon-button"
                            onClick={() =>
                              toggleCardVisibility(
                                card.id
                              )
                            }
                          >
                            {visible
                              ? "🙈"
                              : "👁"}
                          </button>
                        </div>

                        <small>
                          {card.cardType}
                          {" • "}
                          Expires{" "}
                          {
                            card.expiryMonth
                          }
                          /
                          {
                            card.expiryYear
                          }
                        </small>
                      </div>

                      <div className="item-actions">
                        <button
                          onClick={() =>
                            editCard(
                              card
                            )
                          }
                        >
                          Edit
                        </button>

                        <button
                          className="danger-button"
                          onClick={() =>
                            deleteCard(
                              card.id
                            )
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                }
              )}

              {vault.cards
                .length ===
                0 && (
                <div className="empty-large">
                  <div>
                    💳
                  </div>

                  <h3>
                    No cards yet
                  </h3>

                  <p>
                    Add your first
                    card to your
                    encrypted vault.
                  </p>

                  <button
                    className="primary-button"
                    onClick={() => {
                      resetCardForm();
                      setShowCardForm(
                        true
                      );
                    }}
                  >
                    + Add Card
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {!securityView && view ===
          "accounts" && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>
                  Bank Accounts
                </h2>

                <p>
                  Account numbers are
                  masked by default.
                </p>
              </div>

              <button
                className="primary-button"
                onClick={() => {
                  resetAccountForm();
                  setShowAccountForm(
                    true
                  );
                }}
              >
                + Add Account
              </button>
            </div>

            {showAccountForm && (
              <div className="form-panel">
                <h3>
                  {editingAccountId
                    ? "Edit Bank Account"
                    : "Add Bank Account"}
                </h3>

                <div className="form-grid">
                  <div>
                    <label>
                      Bank *
                    </label>

                    <input
                      value={
                        accountForm.bank
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            bank:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="HDFC Bank"
                    />
                  </div>

                  <div>
                    <label>
                      Account Holder *
                    </label>

                    <input
                      value={
                        accountForm.accountHolder
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            accountHolder:
                              e.target
                                .value,
                          }
                        )
                      }
                    />
                  </div>

                  <div>
                    <label>
                      Account Number *
                    </label>

                    <input
                      type="password"
                      value={
                        accountForm.accountNumber
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            accountNumber:
                              e.target
                                .value,
                          }
                        )
                      }
                      inputMode="numeric"
                    />
                  </div>

                  <div>
                    <label>
                      IFSC *
                    </label>

                    <input
                      value={
                        accountForm.ifsc
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            ifsc:
                              e.target
                                .value
                                .toUpperCase(),
                          }
                        )
                      }
                      placeholder="HDFC0001234"
                    />
                  </div>

                  <div>
                    <label>
                      Account Type
                    </label>

                    <select
                      value={
                        accountForm.accountType
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            accountType:
                              e.target
                                .value as
                                | "Savings"
                                | "Current"
                                | "Other",
                          }
                        )
                      }
                    >
                      <option value="Savings">
                        Savings
                      </option>

                      <option value="Current">
                        Current
                      </option>

                      <option value="Other">
                        Other
                      </option>
                    </select>
                  </div>

                  <div>
                    <label>
                      Branch
                    </label>

                    <input
                      value={
                        accountForm.branch
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            branch:
                              e.target
                                .value,
                          }
                        )
                      }
                    />
                  </div>

                  <div>
                    <label>
                      UPI ID
                    </label>

                    <input
                      value={
                        accountForm.upiId
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            upiId:
                              e.target
                                .value,
                          }
                        )
                      }
                      placeholder="name@bank"
                    />
                  </div>

                  <div className="full">
                    <label>
                      Notes
                    </label>

                    <textarea
                      value={
                        accountForm.notes
                      }
                      onChange={(e) =>
                        setAccountForm(
                          {
                            ...accountForm,
                            notes:
                              e.target
                                .value,
                          }
                        )
                      }
                    />
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    onClick={
                      resetAccountForm
                    }
                  >
                    Cancel
                  </button>

                  <button
                    className="primary-button"
                    onClick={
                      saveBankAccount
                    }
                    disabled={
                      loading
                    }
                  >
                    {loading
                      ? "Saving..."
                      : editingAccountId
                      ? "Update Account"
                      : "Save Account"}
                  </button>
                </div>
              </div>
            )}

            <div className="items">
              {vault.bankAccounts.map(
                (account) => {
                  const visible =
                    visibleAccounts.has(
                      account.id
                    );

                  return (
                    <div
                      className="vault-item"
                      key={
                        account.id
                      }
                    >
                      <div className="item-icon">
                        🏦
                      </div>

                      <div className="item-main">
                        <h3>
                          {
                            account.bank
                          }
                        </h3>

                        <span>
                          {
                            account.accountHolder
                          }
                        </span>

                        <div className="sensitive-value">
                          {visible
                            ? account.accountNumber
                            : maskNumber(
                                account.accountNumber
                              )}

                          <button
                            className="icon-button"
                            onClick={() =>
                              toggleAccountVisibility(
                                account.id
                              )
                            }
                          >
                            {visible
                              ? "🙈"
                              : "👁"}
                          </button>
                        </div>

                        <small>
                          {
                            account.accountType
                          }
                          {" • "}
                          {
                            account.ifsc
                          }
                        </small>
                      </div>

                      <div className="item-actions">
                        <button
                          onClick={() =>
                            editBankAccount(
                              account
                            )
                          }
                        >
                          Edit
                        </button>

                        <button
                          className="danger-button"
                          onClick={() =>
                            deleteBankAccount(
                              account.id
                            )
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                }
              )}

              {vault
                .bankAccounts
                .length ===
                0 && (
                <div className="empty-large">
                  <div>
                    🏦
                  </div>

                  <h3>
                    No bank accounts yet
                  </h3>

                  <p>
                    Add your first bank
                    account to your
                    encrypted vault.
                  </p>

                  <button
                    className="primary-button"
                    onClick={() => {
                      resetAccountForm();
                      setShowAccountForm(
                        true
                      );
                    }}
                  >
                    + Add Account
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;