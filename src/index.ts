#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  checkLoginStatus,
  initiateLogin,
  confirmLogin,
  logout,
  getAccountBalances,
  getTransactions,
  transferFunds,
  payBill,
  mobileDeposit,
  getInsurancePolicies,
  fileClaim,
  getClaimStatus,
  getInvestmentAccounts,
  getCreditCards,
  getCreditCardTransactions,
  getLoans,
} from "./browser.js";

// ─── Server Setup ─────────────────────────────────────────────────────────────

const server = new Server(
  { name: "striderlabs-mcp-usaa", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── Tool Definitions ─────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    // Auth
    {
      name: "usaa_status",
      description: "Check USAA login status for the current session",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_login",
      description: "Open USAA login page in browser. User must complete login manually (including MFA). Call usaa_confirm_login after logging in.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_confirm_login",
      description: "Confirm and save USAA session after manual login in browser",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_logout",
      description: "Clear USAA session and log out",
      inputSchema: { type: "object", properties: {} },
    },

    // Banking
    {
      name: "usaa_get_account_balances",
      description: "Get all USAA account balances (checking, savings, money market, etc.)",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_get_transactions",
      description: "Get transaction history for a specific account",
      inputSchema: {
        type: "object",
        required: ["account_id"],
        properties: {
          account_id: { type: "string", description: "Account ID from usaa_get_account_balances" },
          limit: { type: "number", description: "Maximum transactions to return (default: 20, max: 100)", default: 20 },
          start_date: { type: "string", description: "Start date filter (YYYY-MM-DD)" },
          end_date: { type: "string", description: "End date filter (YYYY-MM-DD)" },
        },
      },
    },
    {
      name: "usaa_transfer_funds",
      description: "Transfer money between USAA accounts. Requires confirm=true to execute.",
      inputSchema: {
        type: "object",
        required: ["from_account_id", "to_account_id", "amount", "confirm"],
        properties: {
          from_account_id: { type: "string", description: "Source account ID" },
          to_account_id: { type: "string", description: "Destination account ID" },
          amount: { type: "number", description: "Amount to transfer in USD" },
          scheduled_date: { type: "string", description: "Date to send transfer (YYYY-MM-DD), defaults to today" },
          memo: { type: "string", description: "Optional memo/note for the transfer" },
          confirm: { type: "boolean", description: "Must be true to execute the transfer" },
        },
      },
    },
    {
      name: "usaa_pay_bill",
      description: "Pay a bill via USAA Bill Pay. Requires confirm=true to execute.",
      inputSchema: {
        type: "object",
        required: ["payee_id", "amount", "from_account_id", "confirm"],
        properties: {
          payee_id: { type: "string", description: "Payee ID or name from your saved payees" },
          amount: { type: "number", description: "Payment amount in USD" },
          from_account_id: { type: "string", description: "Account ID to pay from" },
          scheduled_date: { type: "string", description: "Payment date (YYYY-MM-DD), defaults to next available date" },
          memo: { type: "string", description: "Optional memo for the payment" },
          confirm: { type: "boolean", description: "Must be true to execute the payment" },
        },
      },
    },
    {
      name: "usaa_mobile_deposit",
      description: "Deposit a check via mobile deposit. Requires front and back check image file paths.",
      inputSchema: {
        type: "object",
        required: ["account_id", "amount", "check_image_front_path", "check_image_back_path", "confirm"],
        properties: {
          account_id: { type: "string", description: "Account ID to deposit into" },
          amount: { type: "number", description: "Check amount in USD" },
          check_image_front_path: { type: "string", description: "Absolute file path to front of check image (JPG/PNG)" },
          check_image_back_path: { type: "string", description: "Absolute file path to back of check image (JPG/PNG)" },
          confirm: { type: "boolean", description: "Must be true to submit the deposit" },
        },
      },
    },

    // Insurance
    {
      name: "usaa_get_insurance_policies",
      description: "Get all USAA insurance policies (auto, home, renters, life, etc.)",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_file_claim",
      description: "File an insurance claim with USAA. Requires confirm=true to submit.",
      inputSchema: {
        type: "object",
        required: ["policy_number", "claim_type", "description", "incident_date", "confirm"],
        properties: {
          policy_number: { type: "string", description: "Policy number to file claim against" },
          claim_type: { type: "string", description: "Type of claim (e.g., Auto - Collision, Home - Water Damage, etc.)" },
          description: { type: "string", description: "Description of the incident or loss" },
          incident_date: { type: "string", description: "Date of incident (YYYY-MM-DD)" },
          contact_phone: { type: "string", description: "Best phone number for follow-up contact" },
          confirm: { type: "boolean", description: "Must be true to submit the claim" },
        },
      },
    },
    {
      name: "usaa_get_claim_status",
      description: "Get status of insurance claims",
      inputSchema: {
        type: "object",
        properties: {
          claim_number: { type: "string", description: "Specific claim number to look up (optional — returns all if omitted)" },
        },
      },
    },

    // Investments
    {
      name: "usaa_get_investment_accounts",
      description: "Get USAA investment accounts (brokerage, IRA, 529, etc.) with holdings and performance",
      inputSchema: { type: "object", properties: {} },
    },

    // Credit Cards
    {
      name: "usaa_get_credit_cards",
      description: "Get all USAA credit cards with balances, available credit, and payment info",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "usaa_get_credit_card_transactions",
      description: "Get transaction history for a specific USAA credit card",
      inputSchema: {
        type: "object",
        required: ["card_id"],
        properties: {
          card_id: { type: "string", description: "Card ID from usaa_get_credit_cards" },
          limit: { type: "number", description: "Maximum transactions to return (default: 20)", default: 20 },
        },
      },
    },

    // Loans
    {
      name: "usaa_get_loans",
      description: "Get all USAA loans (auto, personal, mortgage, VA loan, etc.) with balances and payment info",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

// ─── Tool Handler ─────────────────────────────────────────────────────────────

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;

  try {
    switch (name) {
      // ── Auth ──────────────────────────────────────────────────────────────
      case "usaa_status": {
        const status = await checkLoginStatus();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                status.isLoggedIn
                  ? { success: true, isLoggedIn: true, memberName: status.memberName, memberId: status.memberId }
                  : { success: true, isLoggedIn: false, message: "Not logged in. Call usaa_login to authenticate." }
              ),
            },
          ],
        };
      }

      case "usaa_login": {
        const result = await initiateLogin();
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      }

      case "usaa_confirm_login": {
        const result = await confirmLogin();
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      }

      case "usaa_logout": {
        const result = await logout();
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      }

      // ── Banking ───────────────────────────────────────────────────────────
      case "usaa_get_account_balances": {
        const data = await getAccountBalances();
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      case "usaa_get_transactions": {
        const { account_id, limit, start_date, end_date } = args as {
          account_id: string;
          limit?: number;
          start_date?: string;
          end_date?: string;
        };
        const data = await getTransactions(account_id, limit ?? 20, start_date, end_date);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      case "usaa_transfer_funds": {
        const { from_account_id, to_account_id, amount, scheduled_date, memo, confirm } = args as {
          from_account_id: string;
          to_account_id: string;
          amount: number;
          scheduled_date?: string;
          memo?: string;
          confirm: boolean;
        };
        if (!confirm) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  message: `Transfer of $${amount.toFixed(2)} from ${from_account_id} to ${to_account_id} NOT submitted. Set confirm=true to execute.`,
                }),
              },
            ],
          };
        }
        const result = await transferFunds(from_account_id, to_account_id, amount, scheduled_date, memo);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, transfer: result }) }] };
      }

      case "usaa_pay_bill": {
        const { payee_id, amount, from_account_id, scheduled_date, memo, confirm } = args as {
          payee_id: string;
          amount: number;
          from_account_id: string;
          scheduled_date?: string;
          memo?: string;
          confirm: boolean;
        };
        if (!confirm) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  message: `Bill payment of $${amount.toFixed(2)} to ${payee_id} NOT submitted. Set confirm=true to execute.`,
                }),
              },
            ],
          };
        }
        const result = await payBill(payee_id, amount, from_account_id, scheduled_date, memo);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, payment: result }) }] };
      }

      case "usaa_mobile_deposit": {
        const { account_id, amount, check_image_front_path, check_image_back_path, confirm } = args as {
          account_id: string;
          amount: number;
          check_image_front_path: string;
          check_image_back_path: string;
          confirm: boolean;
        };
        if (!confirm) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  message: `Check deposit of $${amount.toFixed(2)} NOT submitted. Set confirm=true to execute.`,
                }),
              },
            ],
          };
        }
        const result = await mobileDeposit(account_id, amount, check_image_front_path, check_image_back_path);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, deposit: result }) }] };
      }

      // ── Insurance ─────────────────────────────────────────────────────────
      case "usaa_get_insurance_policies": {
        const data = await getInsurancePolicies();
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      case "usaa_file_claim": {
        const { policy_number, claim_type, description, incident_date, contact_phone, confirm } = args as {
          policy_number: string;
          claim_type: string;
          description: string;
          incident_date: string;
          contact_phone?: string;
          confirm: boolean;
        };
        if (!confirm) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  message: `Claim for policy ${policy_number} (${claim_type}) NOT submitted. Set confirm=true to file claim.`,
                }),
              },
            ],
          };
        }
        const result = await fileClaim(policy_number, claim_type, description, incident_date, contact_phone);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, claim: result }) }] };
      }

      case "usaa_get_claim_status": {
        const { claim_number } = args as { claim_number?: string };
        const data = await getClaimStatus(claim_number);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      // ── Investments ───────────────────────────────────────────────────────
      case "usaa_get_investment_accounts": {
        const data = await getInvestmentAccounts();
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      // ── Credit Cards ──────────────────────────────────────────────────────
      case "usaa_get_credit_cards": {
        const data = await getCreditCards();
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      case "usaa_get_credit_card_transactions": {
        const { card_id, limit } = args as { card_id: string; limit?: number };
        const data = await getCreditCardTransactions(card_id, limit ?? 20);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      // ── Loans ─────────────────────────────────────────────────────────────
      case "usaa_get_loans": {
        const data = await getLoans();
        return { content: [{ type: "text", text: JSON.stringify({ success: true, ...data }) }] };
      }

      default:
        return {
          content: [{ type: "text", text: JSON.stringify({ success: false, error: `Unknown tool: ${name}` }) }],
          isError: true,
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    let hint = "";
    if (message.includes("net::ERR") || message.includes("Navigation")) {
      hint = " — Check your internet connection and USAA session. Try usaa_login to re-authenticate.";
    } else if (message.includes("Timeout") || message.includes("timeout")) {
      hint = " — Page took too long. USAA may be slow or the selector changed. Try again or re-login.";
    } else if (message.includes("not logged")) {
      hint = " — Call usaa_login first, then usaa_confirm_login to save your session.";
    }
    return {
      content: [{ type: "text", text: JSON.stringify({ success: false, error: message + hint }) }],
      isError: true,
    };
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
