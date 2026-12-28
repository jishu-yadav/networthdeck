# NetWorthDeck — AI-Native Personal Balance Sheet & Net Worth Tracker

> **Live Production:** [networthdeck.jishuyadav.com](https://networthdeck.jishuyadav.com) · **Dev Preview:** [dev-networthdeck.jishuyadav.com](https://dev-networthdeck.jishuyadav.com)  
> Built by **Jishu Yadav** (`jishu-yadav`) · Companion to [Trackly](https://trackly.jishuyadav.com)

![Next.js 15](https://img.shields.io/badge/Next.js-15%20App%20Router-000000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript)
![Prisma](https://img.shields.io/badge/Prisma-PostgreSQL%2016%20%2F%20SQLite-2D3748?logo=prisma)
![Gemini AI](https://img.shields.io/badge/AI-Gemini%203.5%20Flash%20Lite%20%2B%20MCP-4285F4?logo=googlegemini)
![i18n](https://img.shields.io/badge/i18n-English%20%2B%20%E0%A4%B9%E0%A4%BF%E0%A4%A8%E0%A5%8D%E0%A4%A6%E0%A5%80-059669)

**NetWorthDeck** is a full-stack, India-first personal balance-sheet & wealth intelligence platform engineered with exact 64-bit `BigInt` paise arithmetic, multi-currency FX snapshot freezing, 60-second monthly check-ins, broker CSV imports, deterministic FIRE projections, Human-in-the-Loop (HITL) Gemini AI, and a built-in Streamable HTTP MCP server.

---

## Key Capabilities

- **Exact 64-bit `BigInt` Paise & Frozen FX Math:** Zero floating-point rounding drift across INR assets/liabilities and foreign holdings (`USD`, `EUR`, `GBP`, `SGD`, `AED` — e.g. US RSUs/ETFs).
- **Executive Balance-Sheet Dashboard:** Net Worth trajectory (6M/12M/24M), Liquid vs Semi-Liquid vs Illiquid split, Debt-to-Asset ratio, Weighted Loan APR, Emergency Runway (months), Home Equity (Property − Linked Home Loan), and excluded unvested ESOP tracking.
- **Asset Allocation Drift & Rebalancing:** Standardized 8-class Indian taxonomy (Cash, Fixed Income, Indian Equity, Global Equity/RSUs, EPF/PPF/NPS, Gold/SGB, Real Estate, Alternatives) with strict 100% (`10000` bps) target enforcement and INR rebalance actions.
- **60-Second Monthly Check-In Wizard & Broker CSV ETL:** Batch-update all balances with live projected Net Worth delta, or import **Zerodha Kite / Groww / MFCentral / Generic CSV** with preview-before-commit and SHA-256 duplicate file detection.
- **Deterministic Wealth & FIRE Simulator:** Exact `BigInt` monthly-compounding projections for saved milestones plus an interactive what-if slider simulator.
- **AI-Native Assistant + Built-in Streamable HTTP MCP (`/api/mcp`):**
  - 14 canonical Zod-validated tools shared by both Gemini (`gemini-3.5-flash-lite` + deterministic offline fallback) and external MCP clients (`Authorization: Bearer nwd_...`).
  - Code-level HITL allowlist (`IN_APP_LLM_BLOCKED_TOOLS`) ensures zero unauthorized balance-sheet mutations and flags >50% valuation swings before approval.
  - 20-case golden AI evaluation harness (`npm run eval:ai`).
- **Multi-Language (`English + हिन्दी`) & Mobile-First iPhone 15 PWA:** Zero external font CDNs, Vitest 100% key-parity tests, `16px` anti-zoom inputs, and safe-area bottom navigation.
- **Security Hardened by Default:** `scrypt` + `HttpOnly` DB sessions, strict `userId` IDOR ownership checks, CSRF `Origin` middleware, CSP/HSTS/`X-Frame-Options: DENY` headers, CSV formula-injection neutralization, sliding-window rate limits, and isolated private PostgreSQL 16 Docker network.

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system diagrams, financial invariants, and Architecture Decision Records (ADRs).

---

## Local Development (Zero Setup)

```bash
npm install
cp .env.example .env
npx prisma generate && npx prisma db push
npm run db:seed       # Seeds 12-month Indian household demo workspace
npm run dev           # http://localhost:3000
```

### Tests & Golden AI Evals

```bash
npm test              # Vitest: BigInt math, carry-forward, IDOR, i18n parity, HITL, CSV ETL
npm run eval:ai       # 20-case Golden AI & HITL safety evaluation harness
npm run build         # Production Next.js standalone build
```

---

## Connecting External MCP Clients

Generate a revocable Bearer token (`nwd_...`) in **Settings → MCP Server & API Tokens**, then configure your MCP client:

```json
{
  "mcpServers": {
    "networthdeck": {
      "url": "https://networthdeck.jishuyadav.com/api/mcp",
      "headers": {
        "Authorization": "Bearer nwd_your_token_here"
      }
    }
  }
}
```
