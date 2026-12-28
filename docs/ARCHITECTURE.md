# NetWorthDeck — System Architecture & Design Decisions

## 1. Architectural Overview

**NetWorthDeck** is a layered Next.js 15 modular monolith engineered for exact personal balance-sheet tracking, deterministic wealth intelligence, and safe Agentic AI (Gemini tool calling + code-level HITL approval + built-in Streamable HTTP MCP server).

```mermaid
flowchart TD
    subgraph Clients["Clients"]
        Web["Desktop & iPhone 15 PWA (EN / हिन्दी)"]
        MCPClient["External AI Clients (Antigravity / Claude / Cursor)"]
    end

    subgraph Edge["Cloudflare Edge"]
        Tunnel["Cloudflare Tunnel (QUIC) + TLS"]
    end

    subgraph Monolith["NetWorthDeck Modular Monolith (Next.js 15 Standalone)"]
        UI["UI Layer (React 19 + Tailwind v4 + Recharts)"]
        API["REST API (/api/v1/*) + CSRF + Rate Limiter + Zod"]
        MCP["Streamable HTTP MCP Server (/api/mcp)"]
        Agent["AI Orchestrator (Gemini 3.5 Flash Lite + Offline Fallback)"]
        Tools["Canonical Validated Tool Registry (14 Tools)"]
        Engine["ValuationEngine (BigInt Paise + Frozen FX + Carry-Forward)"]
        Analytics["Deterministic Analytics (Attribution, Drift, Runway, FIRE)"]
        ETL["Broker CSV ETL (Zerodha / Groww / MFCentral / Generic)"]
    end

    subgraph Data["Isolated Persistence (Private Bridge Network)"]
        PG["PostgreSQL 16 (Prod/Dev Docker) / SQLite (Local Dev)"]
    end

    Web -->|HTTPS| Tunnel --> UI
    MCPClient -->|Bearer nwd_...| Tunnel --> MCP
    UI --> API
    API --> Agent --> Tools
    MCP --> Tools
    API --> ETL --> Engine
    Tools --> Analytics --> PG
    Tools -->|"HITL Proposal → User Approves"| Engine --> PG
```

---

## 2. Core Financial Invariants

$$\text{Net Worth}(D) = \sum_{a \in \text{Assets}(D)} V_{\text{INR}}(a, D) - \sum_{l \in \text{Liabilities}(D)} V_{\text{INR}}(l, D)$$

1. **Exact 64-bit `BigInt` Paise & Basis Points:** All INR amounts are stored in integer paise (`₹1,25,00,000.50` = `1250000050n`) and percentages/APRs in basis points (`8.65%` = `865`). Zero floating-point math exists in balance-sheet calculations.
2. **Frozen Multi-Currency FX Snapshots:** Every `ValuationSnapshot` persists `nativeAmountMinor`, `fxRateMicros` (INR per unit × $10^6$), and `inrAmountPaise` computed with half-up integer rounding. Updating today's USD/INR rate never rewrites historical net worth.
3. **Carry-Forward As-Of Semantics:** For any date $D$, a holding's value is its latest `ValuationSnapshot` with `valuationDate <= D`, returning `0n` before its first snapshot or after `closedDate`.
4. **Zero Double-Counting on Leveraged Assets:** Real estate is stored at gross market value (`ASSET`) and its mortgage as remaining principal (`LIABILITY`), optionally linked via `linkedAssetId` to display *Home Equity = Property − Loan* without distorting Net Worth.
5. **Contribution vs Market Gain Attribution:** Optional `costBasisInrPaise` decomposes $\Delta\text{Value}$ into $\Delta\text{CostBasis}$ (net contributions) and $\Delta\text{Value} - \Delta\text{CostBasis}$ (market & FX gains).

---

## 3. Architecture Decision Records (ADRs)

- **ADR-01 — Unified `Holding` Table:** Assets and liabilities share one `Holding` table (`side: ASSET | LIABILITY`) so `ValuationSnapshot` maintains a single non-null FK, one `@@unique([holdingId, valuationDate])` constraint, and unified check-in / CSV ETL pipelines.
- **ADR-02 — Code-Level HITL Allowlist (`IN_APP_LLM_BLOCKED_TOOLS`):** `commit_proposal` is excluded from Gemini function declarations and blocked at runtime in `agent.service.ts`, guaranteeing **0% unauthorized balance-sheet mutations** even under prompt injection.
- **ADR-03 — Dual Prisma Schemas:** SQLite (`prisma/schema.prisma`) gives instant zero-setup `localhost` iteration, while `prisma/schema.postgres.prisma` runs PostgreSQL 16 in Docker with an isolated `prisma-cli` stage for safe `prisma db push` on boot.
- **ADR-04 — Zero LLM Arithmetic:** Every KPI, attribution delta, allocation drift, emergency runway, and FIRE compounding projection is computed deterministically in TypeScript (`BigInt`); the LLM only orchestrates tools and explains structured numbers.
