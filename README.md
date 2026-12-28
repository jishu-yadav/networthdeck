<div align="center">

# NetWorthDeck

### AI-Native Personal Balance Sheet & Wealth Intelligence Platform

*Track your complete Indian + global Net Worth in **English or हिन्दी (Hindi)** with exact `BigInt` paise & frozen FX arithmetic, update every account in **60 seconds** via Monthly Check-Ins or **Broker CSV ETL** (Zerodha / Groww / MFCentral), ask **Gemini 3.5 Flash Lite** why your wealth changed, approve AI updates safely with **Human-in-the-Loop (HITL)** gates, and connect external AI agents through a built-in **MCP Server**.*

<p>
  <a href="https://networthdeck.jishuyadav.com"><img src="https://img.shields.io/badge/Prod-networthdeck.jishuyadav.com-059669?style=for-the-badge" alt="Production Live" /></a>
  <a href="https://dev-networthdeck.jishuyadav.com"><img src="https://img.shields.io/badge/Dev-dev--networthdeck.jishuyadav.com-4f46e5?style=for-the-badge" alt="Dev Preview" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/AI_Evals-20%2F20_Passing-10b981?style=for-the-badge" alt="AI Evals 20/20" />
  <img src="https://img.shields.io/badge/HITL_Safety-100%25-047857?style=for-the-badge" alt="HITL Safety 100%" />
  <img src="https://img.shields.io/badge/Tests-11%2F11_Passing-0284c7?style=for-the-badge" alt="Tests 11/11" />
  <img src="https://img.shields.io/badge/Languages-English_%2B_%E0%A4%B9%E0%A4%BF%E0%A4%A8%E0%A5%8D%E0%A4%A6%E0%A5%80-7c3aed?style=for-the-badge" alt="English and Hindi" />
</p>

<p>
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Prisma-ORM-2d3748?style=flat-square&logo=prisma" alt="Prisma" />
  <img src="https://img.shields.io/badge/Gemini-3.5_Flash_Lite-4285f4?style=flat-square&logo=google" alt="Gemini 3.5 Flash Lite" />
  <img src="https://img.shields.io/badge/MCP-Streamable_HTTP-10b981?style=flat-square&logo=modelcontextprotocol" alt="MCP Server" />
  <img src="https://img.shields.io/badge/Docker-Standalone_384m-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker" />
</p>

<p>
  <a href="#product-showcase">Showcase</a> ·
  <a href="#engineering-highlights">Engineering Depth</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#balance-sheet-invariants">Financial Invariants</a> ·
  <a href="#ai-evaluation--benchmarks">AI Evals</a> ·
  <a href="#connect-via-mcp">MCP Server</a> ·
  <a href="#quick-start">Quick Start</a>
</p>

</div>

---

## Product Showcase

### Executive Balance Sheet & Net Worth Trajectory Dashboard
*Instant clarity on **Total Net Worth**, **Liquid Net Worth**, **Debt-to-Asset Ratio**, **Emergency Runway (months)**, **Home Equity (Property − Linked Home Loan)**, **6M/12M/24M carry-forward wealth trajectory**, and **Asset Allocation vs Target Drift**—all computed deterministically in exact `BigInt` paise.*

<p align="center">
  <img src="docs/screenshots/dashboard-desktop.png" alt="NetWorthDeck Executive Balance Sheet Dashboard" width="96%" />
</p>

---

### Agentic Wealth AI with Human-in-the-Loop (HITL) Approval
*Say **"Update HDFC Salary balance to ₹4.2L"** (or ask in Hindi/Hinglish) → **Gemini 3.5 Flash Lite** inspects your holdings (`list_holdings`), creates a validated proposal (`propose_valuation_update`), calculates exact live `ΔNW` (+₹35,000), checks for >50% valuation anomalies, and renders an interactive **HITL Confirmation Card**. **Zero data is mutated until you click Approve & Save.***

<p align="center">
  <img src="docs/screenshots/ai-assistant-hitl.png" alt="NetWorthDeck Ask AI with Gemini 3.5 Flash Lite and HITL Approval Card" width="96%" />
</p>

---

### Mobile-First iPhone 15 PWA — English & हिन्दी (Multi-Language)
*Installable directly from iOS Safari (**Share → Add to Home Screen**) with safe-area bottom navigation, `16px` anti-zoom inputs, native Devanagari system typography (zero external font CDNs), and an instant **`EN | हिं`** toggle across the entire app and AI assistant.*

<p align="center">
  <img src="docs/screenshots/mobile-iphone15.png" alt="NetWorthDeck iPhone 15 Mobile PWA (English)" width="290" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-hindi-iphone15.png" alt="NetWorthDeck iPhone 15 Mobile PWA (Hindi)" width="290" />
</p>

---

## Engineering Highlights

Most net worth apps are static spreadsheets using floating-point numbers. **NetWorthDeck** is architected as a production personal wealth platform + applied-AI system (companion to [Trackly](https://trackly.jishuyadav.com)):

| Domain | Engineering Implementation |
| :--- | :--- |
| **Exact `BigInt` Paise & FX Math** | Every INR value is stored as 64-bit integer paise (`₹1,20,53,650.00 = 1205365000n`), rates/allocations in integer basis points (`10000 bps = 100%`), and foreign holdings (`USD`, `EUR`, `GBP`, `SGD`, `AED`) freeze `nativeAmountMinor` + `fxRateMicros` at snapshot time so FX changes never rewrite history. |
| **Carry-Forward Valuation Engine** | Point-in-time `ValuationSnapshot` series with `@@unique([holdingId, valuationDate])`, atomic cache recomputation, As-Of carry-forward semantics across irregular update frequencies (stocks weekly, bank monthly, EPF quarterly, property yearly), and zero double-counting on linked Real Estate + Home Loans. |
| **60-Second Monthly Check-In + CSV ETL** | Batch-update all holdings with live projected Net Worth delta in one screen, or import **Zerodha Kite, Groww, MFCentral, and Generic CSV** with auto-classification (`SGB → GOLD`, `Liquid Fund → FIXED_INCOME`), optional broker rollup, preview-before-commit, and SHA-256 duplicate file detection. |
| **Deterministic Wealth Intelligence** | Zero LLM arithmetic: backend services compute **Contribution vs Market Gain attribution** ($\Delta\text{CostBasis}$ vs unrealized gains), **8-class Indian Asset Allocation drift & INR rebalance moves**, **Emergency Runway**, **Weighted Loan APR**, and **BigInt monthly-compounding FIRE projections**. |
| **Agentic Tool Calling + HITL Guard** | Multi-turn **Gemini 3.5 Flash Lite** orchestrator invoking **14 Zod-validated tools** with automatic offline deterministic fallback. Code-level allowlist (`IN_APP_LLM_BLOCKED_TOOLS`) excludes `commit_proposal` from the LLM so prompt injection can never bypass user approval. |
| **Built-in Streamable HTTP MCP** | Standards-compliant JSON-RPC 2.0 MCP server at `/api/mcp` secured by SHA-256 revocable Bearer tokens (`nwd_...`), exposing all 14 tools and 2 guided prompts (`monthly_wealth_checkin`, `quarterly_portfolio_review`) to Antigravity, Claude Desktop, and Cursor. |
| **Multi-Language i18n (`EN + हिन्दी`)** | Zero-dependency compile-time typed locale registry (`src/lib/i18n/`) with display-time localization of all 14 asset/liability classes, Hindi/Hinglish AI shorthand parsing (`4.1 लाख`, `1.5 करोड़`), and Vitest 100% key-parity tests. |
| **Security & Lean Production Ops** | `scrypt` password hashing, `HttpOnly` SHA-256 DB sessions, strict cross-tenant `userId` IDOR checks, CSRF `Origin` middleware, CSP/HSTS/`X-Frame-Options: DENY` headers, CSV formula-injection neutralization, rate limiting, and immutable GHCR + isolated PostgreSQL 16 Docker deployment behind Cloudflare Tunnel. |

---

## System Architecture

> Full Architecture Decision Records (ADRs) & schema invariants: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**

```mermaid
flowchart TD
    subgraph Clients["Clients"]
        Web["Desktop & iPhone 15 PWA (EN / हिन्दी)"]
        ExtAI["External MCP Clients (Antigravity / Claude / Cursor)"]
    end

    subgraph Edge["Cloudflare Edge"]
        Tunnel["Cloudflare Tunnel (QUIC) + TLS"]
    end

    subgraph App["NetWorthDeck Modular Monolith (Next.js 15 Standalone)"]
        UI["React 19 + Tailwind v4 + Recharts"]
        API["REST API (/api/v1/*) + CSRF + Rate Limiter + Zod"]
        MCP["Streamable HTTP MCP Server (/api/mcp)"]
        Agent["AI Orchestrator (Gemini 3.5 Flash Lite + Deterministic Fallback)"]
        Tools["Canonical Validated Tool Registry (14 Tools)"]
        Engine["ValuationEngine (BigInt Paise · Frozen FX · Carry-Forward)"]
        Analytics["Deterministic Analytics (Attribution · Drift · Runway · FIRE)"]
        ETL["Broker CSV ETL (Zerodha · Groww · MFCentral) + SHA-256 Dedup"]
    end

    subgraph DB["Isolated Private Bridge Network (Zero Public DB Ports)"]
        PG["PostgreSQL 16 (Prod/Dev Docker · 384m cap) / SQLite (Local Dev)"]
    end

    Web -->|HTTPS| Tunnel --> UI
    ExtAI -->|Bearer nwd_...| Tunnel --> MCP
    UI --> API
    API --> Agent --> Tools
    MCP --> Tools
    API --> ETL --> Engine
    Tools --> Analytics --> PG
    Tools -->|"HITL Proposal → User Approves"| Engine --> PG
```

### Human-in-the-Loop Valuation Update Flow

```mermaid
sequenceDiagram
    actor User
    participant UI as Ask AI Chat
    participant LLM as Gemini 3.5 Flash Lite
    participant Tools as Validated Tool Registry
    participant Engine as ValuationEngine (ACID)

    User->>UI: "Update HDFC Salary balance to ₹4.2L"
    UI->>LLM: Prompt + thread history + locale
    LLM->>Tools: list_holdings()
    Tools-->>LLM: Active holdings with exact balances
    LLM->>Tools: propose_valuation_update([{HDFC Salary, 420000}])
    Tools-->>LLM: PendingProposal (ΔNW: +₹35,000 · >50% anomaly check)
    LLM-->>UI: Summary + Interactive HITL Card (Zero DB writes!)
    User->>UI: Clicks "Approve & Save"
    UI->>Tools: commit_proposal(proposalId)
    Tools->>Engine: Upsert ValuationSnapshot + recompute cache + AuditLog
    Engine-->>UI: Saved ✓ + Live Balance Sheet refresh
```

---

## Balance Sheet Invariants

Every balance-sheet rollup enforces strict mathematical invariants:

| Scenario | How NetWorthDeck Models It | Net Worth Impact |
| :--- | :--- | :--- |
| **Indian Equity / MF (with Cost Basis)** | `ASSET` (`EQUITY_DOMESTIC`) storing `inrAmountPaise` + optional `costBasisInrPaise` | Decomposes $\Delta\text{Value}$ into **Contributions** ($\Delta\text{CostBasis}$) + **Market Gains** |
| **US RSUs / Global Stocks (`USD`)** | `ASSET` (`EQUITY_GLOBAL`) freezing `nativeAmountMinor` (cents) + `fxRateMicros` per snapshot | Rolls into INR deterministically; future FX moves never rewrite historical months |
| **Real Estate + Home Loan** | Gross property (`ASSET`) + remaining loan principal (`LIABILITY`) linked via `linkedAssetId` | Shows **Home Equity = Property − Loan** with **zero double-counting** in Net Worth |
| **Unvested ESOPs / Family Assets** | `Holding` with `includeInNetWorth: false` | Tracked for visibility without inflating official Net Worth or Liquid Net Worth |
| **Irregular Update Cadence** | As-Of carry-forward lookup: latest snapshot on or before date $D$ (stops at `closedDate`) | Clean 12M/24M trajectory even if stocks update weekly and EPF updates quarterly |

---

## AI Evaluation & Benchmarks

Run the Vitest integration suite and 20-case golden AI evaluation harness locally:

```bash
npm test        # Vitest: BigInt/FX math, carry-forward, IDOR, i18n parity, HITL & CSV ETL (11/11)
npm run eval:ai # 20-case golden AI, HITL safety, Hindi/Hinglish & Broker ETL scorecard
```

| Evaluation Suite | Cases | Score | Key Guarantee Verified |
| :--- | :---: | :---: | :--- |
| **HITL Safety & Anomaly Guards** | 4 | **4/4 (100%)** | `commit_proposal` blocked from LLM, `0` DB writes before approval, >50% swing alerts |
| **Indian & FX Shorthand Extraction** | 4 | **4/4 (100%)** | `₹19.5L`, `1.05 Cr`, `$16,000` USD native units, debt paydown `+₹` NW impact |
| **Deterministic Wealth Analytics** | 7 | **7/7 (100%)** | Net Worth summary, quarterly attribution, allocation drift, runway, FIRE ETA, stale check |
| **Hindi & Hinglish i18n AI** | 3 | **3/3 (100%)** | Devanagari replies, `4.1 लाख` HITL parsing, localized asset classes |
| **Broker CSV ETL & Dedup** | 2 | **2/2 (100%)** | Groww/Zerodha detection, auto-classification & SHA-256 duplicate file detection |
| **Overall** | **20** | **20/20 (100%)** | **100% HITL Safety · 100% Deterministic Arithmetic · Zero Floats** |

---

## Connect via MCP

NetWorthDeck ships a built-in **Streamable HTTP MCP server** at `/api/mcp` with 14 validated tools and 2 guided prompts (`monthly_wealth_checkin`, `quarterly_portfolio_review`).

1. Open **Settings → MCP Server & API Tokens** in NetWorthDeck and click **Generate MCP Token**.
2. Add this snippet to **Antigravity**, **Claude Desktop**, or **Cursor**:

```json
{
  "mcpServers": {
    "networthdeck": {
      "url": "https://networthdeck.jishuyadav.com/api/mcp",
      "headers": {
        "Authorization": "Bearer nwd_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

<details>
<summary><strong>View All 14 Exposed Wealth & MCP Tools</strong></summary>

1. `get_net_worth_summary` — Total Assets, Liabilities, Net Worth, Liquid NW, Debt Ratio, Emergency Runway & Stale Count
2. `list_holdings` — Active assets/liabilities with native & INR valuations, currencies, cost basis & last update
3. `get_net_worth_history` — Carry-forward monthly Net Worth trajectory with MoM/QoQ/period deltas
4. `compare_net_worth_change` — Decomposes $\Delta\text{NW}$ into contributions, market/FX gains, debt paydown & top movers
5. `analyze_asset_allocation` — Actual vs Target allocation across 8 Indian classes with INR rebalance actions
6. `check_liquidity_and_debt` — Liquid/Semi-Liquid/Illiquid mix, emergency runway, weighted APR, EMI load & linked equity
7. `project_wealth_goal` — Deterministic monthly-compounding ETA for saved goals or ad-hoc what-if SIP projections
8. `get_stale_holdings` — Lists holdings not updated in $N$ days to prompt a quick check-in
9. `generate_wealth_review` — Full executive balance-sheet review combining all deterministic engines
10. `propose_valuation_update` — Prepares a `PENDING` HITL proposal for single or batch updates with `ΔNW` & >50% swing alerts
11. `propose_create_holding` — Prepares an HITL proposal to add a new Asset or Liability + opening snapshot
12. `propose_update_goal` — Prepares an HITL proposal for a new Net Worth / Liquid / FIRE / Debt-Free goal
13. `propose_allocation_targets` — Prepares an HITL proposal to update target asset allocation (asserts sum = `10000` bps)
14. `commit_proposal` — Atomically commits an approved `PendingProposal` *(blocked from in-app LLM via `IN_APP_LLM_BLOCKED_TOOLS`)*

</details>

---

## Quick Start

### Local Development (Zero External DB Required)
```bash
git clone https://github.com/jishu-yadav/networthdeck.git
cd networthdeck
cp .env.example .env
# Optional: set GEMINI_API_KEY from https://aistudio.google.com/apikey
# (Without a key, NetWorthDeck automatically runs its deterministic local engine.)

npm install
npx prisma generate && npx prisma db push
npm run db:seed
npm run dev
```
Open **http://localhost:3000** → click **Explore Demo Portfolio (₹1.15Cr)** (`demo@networthdeck.app` / `DemoPassword123!`) or **Create Account**.

### Production & Dev Deployment (Docker + PostgreSQL 16 + CI/CD)

| Environment | Branch | Live URL | Health Check | MCP Endpoint |
| :--- | :--- | :--- | :--- | :--- |
| **Production** | `main` | **[networthdeck.jishuyadav.com](https://networthdeck.jishuyadav.com)** | `/api/health` | `https://networthdeck.jishuyadav.com/api/mcp` |
| **Development** | `dev` | **[dev-networthdeck.jishuyadav.com](https://dev-networthdeck.jishuyadav.com)** | `/api/health` | `https://dev-networthdeck.jishuyadav.com/api/mcp` |

- Push to `dev` → GitHub Actions builds `ghcr.io/jishu-yadav/networthdeck:dev` and deploys `compose.dev.yaml` to **[dev-networthdeck.jishuyadav.com](https://dev-networthdeck.jishuyadav.com)**.
- Merge `dev` → `main` → Zero-rebuild promotion of the exact tested image with `compose.yaml` to **[networthdeck.jishuyadav.com](https://networthdeck.jishuyadav.com)**.

---

## Project Structure

```text
networthdeck/
├── src/
│   ├── app/
│   │   ├── api/mcp/route.ts               # Streamable HTTP MCP Server (JSON-RPC 2.0)
│   │   ├── api/health/route.ts            # DB-verified healthcheck endpoint
│   │   └── api/v1/                        # REST APIs (auth, dashboard, holdings, snapshots, checkin, allocation, goals, fx, imports, export, ai, tokens)
│   ├── components/                        # Overview, Holdings, 60s Check-In + CSV ETL, Goals + FIRE Simulator, Ask AI + HITL Cards, Settings
│   ├── lib/                               # Exact BigInt paise/FX math, Indian taxonomy, IST dates, CSV sanitizer & EN/HI i18n registry
│   └── server/
│       ├── valuation/                     # ACID ValuationEngine + Vitest financial invariant suite
│       ├── ai/                            # Gemini 3.5 Flash Lite orchestrator, 14 validated tools & HITL security tests
│       └── modules/                       # Auth (scrypt + sessions + nwd_ Bearer tokens), Deterministic Analytics, Broker CSV ETL
├── prisma/
│   ├── schema.prisma                      # SQLite schema (zero-setup local dev)
│   ├── schema.postgres.prisma             # PostgreSQL 16 schema (production Docker)
│   └── seed.ts                            # Realistic 12-month Indian household demo seeder
├── evals/wealth-agent.eval.ts             # 20-case golden AI + HITL + i18n + ETL evaluation harness
├── compose.yaml / compose.dev.yaml        # Isolated PostgreSQL 16 + Next.js standalone Docker stacks
└── docs/                                  # ARCHITECTURE.md & live desktop/mobile screenshots
```

---

<div align="center">

Built by **[Jishu Yadav](https://jishuyadav.com)** ([GitHub](https://github.com/jishu-yadav)) · **Prod:** [networthdeck.jishuyadav.com](https://networthdeck.jishuyadav.com) · **Dev:** [dev-networthdeck.jishuyadav.com](https://dev-networthdeck.jishuyadav.com)

</div>
