import { chromium, type Browser, type BrowserContext, type Page } from "patchright";
import {
  saveAuthData,
  loadAuthData,
  saveSessionInfo,
  loadSessionInfo,
  clearAuthData,
  hasSavedAuth,
} from "./auth.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Account {
  accountId: string;
  accountType: string;
  accountName: string;
  balance: number;
  availableBalance?: number;
  currency: string;
}

export interface Transaction {
  transactionId: string;
  date: string;
  description: string;
  amount: number;
  type: "debit" | "credit";
  category?: string;
  balance?: number;
}

export interface TransferResult {
  confirmationNumber: string;
  fromAccount: string;
  toAccount: string;
  amount: number;
  scheduledDate: string;
  status: string;
}

export interface BillPayResult {
  confirmationNumber: string;
  payee: string;
  amount: number;
  scheduledDate: string;
  status: string;
}

export interface DepositResult {
  confirmationNumber: string;
  accountId: string;
  amount: number;
  status: string;
  availableDate: string;
}

export interface InsurancePolicy {
  policyNumber: string;
  policyType: string;
  status: string;
  effectiveDate: string;
  expirationDate: string;
  premium: number;
  paymentFrequency: string;
  insuredItems?: string[];
}

export interface Claim {
  claimNumber: string;
  policyNumber: string;
  claimType: string;
  filedDate: string;
  status: string;
  description: string;
  estimatedAmount?: number;
  adjuster?: string;
}

export interface InvestmentAccount {
  accountId: string;
  accountType: string;
  accountName: string;
  totalValue: number;
  dayChange: number;
  dayChangePercent: number;
  holdings: Holding[];
}

export interface Holding {
  symbol: string;
  name: string;
  shares: number;
  price: number;
  value: number;
  gainLoss: number;
  gainLossPercent: number;
}

export interface CreditCard {
  cardId: string;
  cardName: string;
  lastFour: string;
  balance: number;
  availableCredit: number;
  creditLimit: number;
  minimumPayment: number;
  dueDate: string;
  apr: number;
  rewardsPoints?: number;
}

export interface Loan {
  loanId: string;
  loanType: string;
  loanName: string;
  originalAmount: number;
  currentBalance: number;
  interestRate: number;
  monthlyPayment: number;
  nextPaymentDate: string;
  payoffDate: string;
  status: string;
}

// ─── Browser Singleton ────────────────────────────────────────────────────────

let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browser) {
    browser = await chromium.launch({ headless: false });
  }
  return browser;
}

async function getContext(): Promise<BrowserContext> {
  if (!context) {
    const b = await getBrowser();
    context = await b.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 900 },
    });

    // Restore saved cookies
    const auth = loadAuthData();
    if (auth?.cookies) {
      await context.addCookies(auth.cookies as Parameters<typeof context.addCookies>[0]);
    }
  }
  return context;
}

async function getPage(): Promise<Page> {
  if (!page) {
    const ctx = await getContext();
    page = await ctx.newPage();
  }
  return page;
}

async function persistCookies(): Promise<void> {
  if (!context) return;
  const cookies = await context.cookies();
  const existing = loadAuthData();
  saveAuthData({
    cookies: cookies as Record<string, string>[],
    sessionToken: existing?.sessionToken,
    csrfToken: existing?.csrfToken,
    savedAt: new Date().toISOString(),
  });
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export async function checkLoginStatus(): Promise<{
  isLoggedIn: boolean;
  memberName?: string;
  memberId?: string;
}> {
  const session = loadSessionInfo();
  if (!session?.isLoggedIn) return { isLoggedIn: false };

  try {
    const p = await getPage();
    await p.goto("https://www.usaa.com/inet/ent_logon/Logon", { waitUntil: "domcontentloaded", timeout: 15000 });
    const memberName = await p
      .locator('[data-testid="member-name"], .member-name, .welcome-name')
      .first()
      .textContent({ timeout: 5000 })
      .catch(() => session.memberName);
    await persistCookies();
    return { isLoggedIn: true, memberName: memberName ?? session.memberName, memberId: session.memberId };
  } catch {
    return { isLoggedIn: session.isLoggedIn, memberName: session.memberName, memberId: session.memberId };
  }
}

export async function initiateLogin(): Promise<{ success: boolean; message: string }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_logon/Logon", { waitUntil: "domcontentloaded", timeout: 20000 });
  return {
    success: true,
    message:
      "Browser opened to USAA login page. Please complete the login in the browser window (including MFA if required). Once logged in, call usaa_confirm_login to save your session.",
  };
}

export async function confirmLogin(): Promise<{ success: boolean; memberName?: string; message: string }> {
  const p = await getPage();
  await persistCookies();

  // Try to detect logged-in state
  const url = p.url();
  const isLoggedIn = url.includes("home") || url.includes("member") || !url.includes("Logon");

  if (isLoggedIn) {
    const memberName = await p
      .locator('[data-testid="member-name"], .member-name, h1')
      .first()
      .textContent({ timeout: 3000 })
      .catch(() => "USAA Member");

    saveSessionInfo({
      isLoggedIn: true,
      memberName: memberName?.trim() ?? "USAA Member",
      lastUpdated: new Date().toISOString(),
    });
    return { success: true, memberName: memberName?.trim(), message: "Session saved successfully." };
  }

  return { success: false, message: "Not yet logged in. Please complete login in the browser window." };
}

export async function logout(): Promise<{ success: boolean; message: string }> {
  clearAuthData();
  if (page) {
    await page.close().catch(() => {});
    page = null;
  }
  if (context) {
    await context.close().catch(() => {});
    context = null;
  }
  return { success: true, message: "Session cleared. You have been logged out." };
}

// ─── Banking ──────────────────────────────────────────────────────────────────

export async function getAccountBalances(): Promise<{ accounts: Account[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_accounts/Accounts", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[data-testid="account-tile"], .account-tile, .account-card', { timeout: 10000 }).catch(() => {});

  const accounts = await p.evaluate(() => {
    const tiles = document.querySelectorAll('[data-testid="account-tile"], .account-tile, .account-card, [class*="account"]');
    return Array.from(tiles).map((tile, idx) => {
      const nameEl = tile.querySelector('[class*="name"], [class*="title"], h2, h3');
      const balanceEl = tile.querySelector('[class*="balance"], [class*="amount"]');
      const typeEl = tile.querySelector('[class*="type"], [class*="product"]');
      return {
        accountId: tile.getAttribute("data-account-id") ?? `account-${idx}`,
        accountType: typeEl?.textContent?.trim() ?? "Account",
        accountName: nameEl?.textContent?.trim() ?? `Account ${idx + 1}`,
        balance: parseFloat(balanceEl?.textContent?.replace(/[^0-9.-]/g, "") ?? "0"),
        currency: "USD",
      };
    });
  });

  await persistCookies();
  return { accounts };
}

export async function getTransactions(
  accountId: string,
  limit: number = 20,
  startDate?: string,
  endDate?: string
): Promise<{ transactions: Transaction[] }> {
  const p = await getPage();
  const url = `https://www.usaa.com/inet/ent_accounts/AccountActivity?accountId=${encodeURIComponent(accountId)}`;
  await p.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[data-testid="transaction-row"], .transaction-row, tr', { timeout: 10000 }).catch(() => {});

  const transactions = await p.evaluate((lim: number) => {
    const rows = document.querySelectorAll('[data-testid="transaction-row"], .transaction-row, tbody tr');
    return Array.from(rows)
      .slice(0, lim)
      .map((row, idx) => {
        const cells = row.querySelectorAll("td");
        const dateEl = row.querySelector('[class*="date"]') ?? cells[0];
        const descEl = row.querySelector('[class*="description"], [class*="merchant"]') ?? cells[1];
        const amtEl = row.querySelector('[class*="amount"]') ?? cells[cells.length - 1];
        const amount = parseFloat(amtEl?.textContent?.replace(/[^0-9.-]/g, "") ?? "0");
        return {
          transactionId: row.getAttribute("data-transaction-id") ?? `txn-${idx}`,
          date: dateEl?.textContent?.trim() ?? new Date().toISOString().split("T")[0],
          description: descEl?.textContent?.trim() ?? "Transaction",
          amount: Math.abs(amount),
          type: (amount < 0 ? "debit" : "credit") as "debit" | "credit",
        };
      });
  }, limit);

  await persistCookies();
  return { transactions };
}

export async function transferFunds(
  fromAccountId: string,
  toAccountId: string,
  amount: number,
  scheduledDate?: string,
  memo?: string
): Promise<TransferResult> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_transfers/Transfers", { waitUntil: "domcontentloaded", timeout: 20000 });

  // Fill transfer form — let real failures surface (no silent swallow on critical steps).
  await p.selectOption('[name="fromAccount"], [data-testid="from-account"]', fromAccountId);
  await p.selectOption('[name="toAccount"], [data-testid="to-account"]', toAccountId);
  await p.fill('[name="amount"], [data-testid="transfer-amount"]', amount.toFixed(2));
  if (memo) await p.fill('[name="memo"], [data-testid="memo"]', memo).catch(() => {});

  await p.click('[type="submit"], [data-testid="submit-transfer"]');
  await p.waitForTimeout(2000);

  // Read the REAL confirmation from the page. If none is found, we must NOT fabricate one.
  const confirmation = await p
    .locator('[class*="confirmation"], [data-testid="confirmation-number"]')
    .first()
    .textContent({ timeout: 5000 })
    .catch(() => null);

  await persistCookies();

  const confirmationNumber = confirmation?.trim();
  if (!confirmationNumber) {
    throw new Error(
      "Could not confirm the transfer — no confirmation number was found on the page. " +
        "The transfer may NOT have completed. Please verify in your USAA account before retrying."
    );
  }

  return {
    confirmationNumber,
    fromAccount: fromAccountId,
    toAccount: toAccountId,
    amount,
    scheduledDate: scheduledDate ?? new Date().toISOString().split("T")[0],
    status: "Pending",
  };
}

export async function payBill(
  payeeId: string,
  amount: number,
  fromAccountId: string,
  scheduledDate?: string,
  memo?: string
): Promise<BillPayResult> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_billpay/BillPay", { waitUntil: "domcontentloaded", timeout: 20000 });

  // Fill bill-pay form — let real failures surface (no silent swallow on critical steps).
  await p.selectOption('[name="payee"], [data-testid="payee-select"]', payeeId);
  await p.fill('[name="amount"], [data-testid="payment-amount"]', amount.toFixed(2));
  await p.selectOption('[name="fromAccount"], [data-testid="from-account"]', fromAccountId);
  if (scheduledDate) await p.fill('[name="date"], [data-testid="payment-date"]', scheduledDate).catch(() => {});

  await p.click('[type="submit"], [data-testid="submit-payment"]');
  await p.waitForTimeout(2000);

  // Read the REAL confirmation from the page. If none is found, we must NOT fabricate one.
  const confirmation = await p
    .locator('[class*="confirmation"]')
    .first()
    .textContent({ timeout: 5000 })
    .catch(() => null);

  await persistCookies();

  const confirmationNumber = confirmation?.trim();
  if (!confirmationNumber) {
    throw new Error(
      "Could not confirm the bill payment — no confirmation number was found on the page. " +
        "The payment may NOT have completed. Please verify in your USAA account before retrying."
    );
  }

  return {
    confirmationNumber,
    payee: payeeId,
    amount,
    scheduledDate: scheduledDate ?? new Date().toISOString().split("T")[0],
    status: "Scheduled",
  };
}

export async function mobileDeposit(
  accountId: string,
  amount: number,
  checkImageFrontPath: string,
  checkImageBackPath: string
): Promise<DepositResult> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_deposits/Deposits", { waitUntil: "domcontentloaded", timeout: 20000 });

  // Fill deposit form — let real failures surface (no silent swallow on critical steps).
  await p.selectOption('[name="account"], [data-testid="deposit-account"]', accountId);
  await p.fill('[name="amount"], [data-testid="check-amount"]', amount.toFixed(2));

  const frontInput = p.locator('[name="frontImage"], input[type="file"]').first();
  await frontInput.setInputFiles(checkImageFrontPath);
  const backInput = p.locator('[name="backImage"], input[type="file"]').nth(1);
  await backInput.setInputFiles(checkImageBackPath);

  await p.click('[type="submit"], [data-testid="submit-deposit"]');
  await p.waitForTimeout(3000);

  // Read the REAL confirmation from the page. If none is found, we must NOT fabricate one.
  const confirmation = await p
    .locator('[class*="confirmation"]')
    .first()
    .textContent({ timeout: 5000 })
    .catch(() => null);

  await persistCookies();

  const confirmationNumber = confirmation?.trim();
  if (!confirmationNumber) {
    throw new Error(
      "Could not confirm the mobile deposit — no confirmation number was found on the page. " +
        "The deposit may NOT have completed. Please verify in your USAA account before retrying."
    );
  }

  const available = new Date();
  available.setDate(available.getDate() + 1);

  return {
    confirmationNumber,
    accountId,
    amount,
    status: "Processing",
    availableDate: available.toISOString().split("T")[0],
  };
}

// ─── Insurance ────────────────────────────────────────────────────────────────

export async function getInsurancePolicies(): Promise<{ policies: InsurancePolicy[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_insurance/Insurance", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[class*="policy"], [data-testid="policy"]', { timeout: 10000 }).catch(() => {});

  const policies = await p.evaluate(() => {
    const cards = document.querySelectorAll('[class*="policy-card"], [class*="policy-tile"], [data-testid*="policy"]');
    return Array.from(cards).map((card, idx) => {
      const numEl = card.querySelector('[class*="policy-number"], [data-testid="policy-number"]');
      const typeEl = card.querySelector('[class*="policy-type"], [class*="product-name"]');
      const statusEl = card.querySelector('[class*="status"]');
      const premiumEl = card.querySelector('[class*="premium"], [class*="amount"]');
      return {
        policyNumber: numEl?.textContent?.trim() ?? `POL${idx + 1}`,
        policyType: typeEl?.textContent?.trim() ?? "Insurance Policy",
        status: statusEl?.textContent?.trim() ?? "Active",
        effectiveDate: "",
        expirationDate: "",
        premium: parseFloat(premiumEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        paymentFrequency: "Monthly",
      };
    });
  });

  await persistCookies();
  return { policies };
}

export async function fileClaim(
  policyNumber: string,
  claimType: string,
  description: string,
  incidentDate: string,
  contactPhone?: string
): Promise<Claim> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_claims/FileClaim", { waitUntil: "domcontentloaded", timeout: 20000 });

  // Fill claim form — let real failures surface (no silent swallow on critical steps).
  await p.selectOption('[name="policyNumber"], [data-testid="policy-select"]', policyNumber);
  await p.selectOption('[name="claimType"], [data-testid="claim-type"]', claimType);
  await p.fill('[name="description"], [data-testid="claim-description"]', description);
  await p.fill('[name="incidentDate"], [data-testid="incident-date"]', incidentDate);
  if (contactPhone) await p.fill('[name="phone"], [data-testid="contact-phone"]', contactPhone).catch(() => {});

  await p.click('[type="submit"], [data-testid="submit-claim"]');
  await p.waitForTimeout(3000);

  // Read the REAL claim number from the page. If none is found, we must NOT fabricate one.
  const claimNumber = await p
    .locator('[class*="claim-number"], [data-testid="claim-number"]')
    .first()
    .textContent({ timeout: 5000 })
    .catch(() => null);

  await persistCookies();

  const resolvedClaimNumber = claimNumber?.trim();
  if (!resolvedClaimNumber) {
    throw new Error(
      "Could not confirm the claim — no claim number was found on the page. " +
        "The claim may NOT have been filed. Please verify in your USAA account before retrying."
    );
  }

  return {
    claimNumber: resolvedClaimNumber,
    policyNumber,
    claimType,
    filedDate: new Date().toISOString().split("T")[0],
    status: "Filed - Under Review",
    description,
  };
}

export async function getClaimStatus(claimNumber?: string): Promise<{ claims: Claim[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_claims/Claims", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[class*="claim"], [data-testid="claim"]', { timeout: 10000 }).catch(() => {});

  const claims = await p.evaluate((filterNum: string | undefined) => {
    const rows = document.querySelectorAll('[class*="claim-row"], [class*="claim-card"], [data-testid*="claim"]');
    return Array.from(rows)
      .map((row, idx) => {
        const numEl = row.querySelector('[class*="claim-number"]');
        const typeEl = row.querySelector('[class*="claim-type"]');
        const statusEl = row.querySelector('[class*="status"]');
        const dateEl = row.querySelector('[class*="date"]');
        const num = numEl?.textContent?.trim() ?? `CLM${idx}`;
        return {
          claimNumber: num,
          policyNumber: "",
          claimType: typeEl?.textContent?.trim() ?? "Claim",
          filedDate: dateEl?.textContent?.trim() ?? "",
          status: statusEl?.textContent?.trim() ?? "Unknown",
          description: "",
        };
      })
      .filter((c) => !filterNum || c.claimNumber === filterNum);
  }, claimNumber);

  await persistCookies();
  return { claims };
}

// ─── Investments ──────────────────────────────────────────────────────────────

export async function getInvestmentAccounts(): Promise<{ accounts: InvestmentAccount[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_investments/Investments", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[class*="investment"], [data-testid="investment"]', { timeout: 10000 }).catch(() => {});

  const accounts = await p.evaluate(() => {
    const cards = document.querySelectorAll('[class*="account-card"], [class*="investment-account"], [data-testid*="account"]');
    return Array.from(cards).map((card, idx) => {
      const nameEl = card.querySelector('[class*="account-name"], h2, h3');
      const valueEl = card.querySelector('[class*="total-value"], [class*="balance"]');
      const changeEl = card.querySelector('[class*="day-change"], [class*="change"]');
      return {
        accountId: card.getAttribute("data-account-id") ?? `inv-${idx}`,
        accountType: "Investment",
        accountName: nameEl?.textContent?.trim() ?? `Investment Account ${idx + 1}`,
        totalValue: parseFloat(valueEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        dayChange: 0,
        dayChangePercent: 0,
        holdings: [],
      };
    });
  });

  await persistCookies();
  return { accounts };
}

// ─── Credit Cards ─────────────────────────────────────────────────────────────

export async function getCreditCards(): Promise<{ cards: CreditCard[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_creditcard/CreditCard", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[class*="card"], [data-testid="credit-card"]', { timeout: 10000 }).catch(() => {});

  const cards = await p.evaluate(() => {
    const tiles = document.querySelectorAll('[class*="card-tile"], [class*="credit-card"], [data-testid*="card"]');
    return Array.from(tiles).map((tile, idx) => {
      const nameEl = tile.querySelector('[class*="card-name"], h2, h3');
      const lastFourEl = tile.querySelector('[class*="last-four"], [class*="card-number"]');
      const balanceEl = tile.querySelector('[class*="balance"], [class*="current-balance"]');
      const limitEl = tile.querySelector('[class*="limit"], [class*="credit-limit"]');
      const dueDateEl = tile.querySelector('[class*="due-date"]');
      const minPayEl = tile.querySelector('[class*="minimum-payment"], [class*="min-payment"]');
      return {
        cardId: tile.getAttribute("data-card-id") ?? `cc-${idx}`,
        cardName: nameEl?.textContent?.trim() ?? `Credit Card ${idx + 1}`,
        lastFour: lastFourEl?.textContent?.replace(/\D/g, "").slice(-4) ?? "0000",
        balance: parseFloat(balanceEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        availableCredit: 0,
        creditLimit: parseFloat(limitEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        minimumPayment: parseFloat(minPayEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        dueDate: dueDateEl?.textContent?.trim() ?? "",
        apr: 0,
      };
    });
  });

  await persistCookies();
  return { cards };
}

export async function getCreditCardTransactions(
  cardId: string,
  limit: number = 20
): Promise<{ transactions: Transaction[] }> {
  const p = await getPage();
  await p.goto(`https://www.usaa.com/inet/ent_creditcard/Transactions?cardId=${encodeURIComponent(cardId)}`, {
    waitUntil: "domcontentloaded",
    timeout: 20000,
  });
  await p.waitForSelector('[class*="transaction"], tr', { timeout: 10000 }).catch(() => {});

  const transactions = await p.evaluate((lim: number) => {
    const rows = document.querySelectorAll('[class*="transaction-row"], tbody tr');
    return Array.from(rows)
      .slice(0, lim)
      .map((row, idx) => {
        const cells = row.querySelectorAll("td");
        const dateEl = row.querySelector('[class*="date"]') ?? cells[0];
        const descEl = row.querySelector('[class*="description"]') ?? cells[1];
        const amtEl = row.querySelector('[class*="amount"]') ?? cells[cells.length - 1];
        const amount = parseFloat(amtEl?.textContent?.replace(/[^0-9.-]/g, "") ?? "0");
        return {
          transactionId: `cc-txn-${idx}`,
          date: dateEl?.textContent?.trim() ?? "",
          description: descEl?.textContent?.trim() ?? "Transaction",
          amount: Math.abs(amount),
          type: (amount < 0 ? "debit" : "credit") as "debit" | "credit",
        };
      });
  }, limit);

  await persistCookies();
  return { transactions };
}

// ─── Loans ────────────────────────────────────────────────────────────────────

export async function getLoans(): Promise<{ loans: Loan[] }> {
  const p = await getPage();
  await p.goto("https://www.usaa.com/inet/ent_loans/Loans", { waitUntil: "domcontentloaded", timeout: 20000 });
  await p.waitForSelector('[class*="loan"], [data-testid="loan"]', { timeout: 10000 }).catch(() => {});

  const loans = await p.evaluate(() => {
    const cards = document.querySelectorAll('[class*="loan-card"], [class*="loan-tile"], [data-testid*="loan"]');
    return Array.from(cards).map((card, idx) => {
      const nameEl = card.querySelector('[class*="loan-name"], h2, h3');
      const typeEl = card.querySelector('[class*="loan-type"]');
      const balanceEl = card.querySelector('[class*="balance"], [class*="current-balance"]');
      const paymentEl = card.querySelector('[class*="monthly-payment"], [class*="payment-amount"]');
      const rateEl = card.querySelector('[class*="interest-rate"], [class*="rate"]');
      const dueDateEl = card.querySelector('[class*="next-payment"], [class*="due-date"]');
      return {
        loanId: card.getAttribute("data-loan-id") ?? `loan-${idx}`,
        loanType: typeEl?.textContent?.trim() ?? "Loan",
        loanName: nameEl?.textContent?.trim() ?? `Loan ${idx + 1}`,
        originalAmount: 0,
        currentBalance: parseFloat(balanceEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        interestRate: parseFloat(rateEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        monthlyPayment: parseFloat(paymentEl?.textContent?.replace(/[^0-9.]/g, "") ?? "0"),
        nextPaymentDate: dueDateEl?.textContent?.trim() ?? "",
        payoffDate: "",
        status: "Active",
      };
    });
  });

  await persistCookies();
  return { loans };
}
