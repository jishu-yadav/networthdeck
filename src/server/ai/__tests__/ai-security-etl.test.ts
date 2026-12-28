import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { escapeCsvCell } from "@/lib/csv";
import {
  IN_APP_LLM_BLOCKED_TOOLS,
  parseIndianShorthandAmount,
  runWealthAgent,
  toGeminiFunctionDeclarations,
} from "@/server/ai/agent.service";
import { executeWealthTool } from "@/server/ai/tools";
import {
  commitPortfolioCsv,
  previewPortfolioCsv,
} from "@/server/modules/imports/csv-import.service";
import { seedDemoWorkspace } from "../../../../prisma/seed";

const TEST_DB_PATH = path.resolve(process.cwd(), "prisma/test-ai.db");
const TEST_DB_URL = `file:${TEST_DB_PATH}`;

let prisma: PrismaClient;
let userId: string;

beforeAll(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  execSync("npx prisma db push --skip-generate", {
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: "pipe",
  });
  prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
  const demo = await seedDemoWorkspace(prisma);
  userId = demo.id;
});

afterAll(async () => {
  await prisma.$disconnect();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

describe("Security Hardening & HITL Enforcement", () => {
  it("excludes direct commit tools from Gemini in-app function declarations", () => {
    expect(IN_APP_LLM_BLOCKED_TOOLS.has("commit_proposal")).toBe(true);
    const decls = toGeminiFunctionDeclarations();
    const names = decls.map((d) => d.name);
    expect(names).not.toContain("commit_proposal");
    expect(names).toContain("propose_valuation_update");
  });

  it("neutralizes spreadsheet formula injection in CSV export cells", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-cmd|' /C calc'!A0")).toBe("'-cmd|' /C calc'!A0");
    expect(escapeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    expect(escapeCsvCell("HDFC, Savings")).toBe('"HDFC, Savings"');
  });

  it("parses Indian shorthand amounts accurately", () => {
    expect(parseIndianShorthandAmount("Update HDFC to ₹4.2L")).toBe(420000);
    expect(parseIndianShorthandAmount("Hit 2.5 Cr corpus")).toBe(25000000);
    expect(parseIndianShorthandAmount("₹85k monthly SIP")).toBe(85000);
  });

  it("enforces two-phase HITL: proposes without writing, warns on >50% swing, commits only after approval", async () => {
    const before = await prisma.holding.findFirstOrThrow({
      where: { userId, name: { contains: "HDFC Salary" } },
    });
    const beforeVal = before.currentValueInrPaise;

    // 1. Propose a large valuation swing (>50%)
    const turn = await runWealthAgent(
      prisma,
      userId,
      "Update HDFC Salary balance to ₹9.5L",
      undefined,
      "en"
    );
    expect(turn.proposal).toBeTruthy();
    expect(turn.proposal?.status).toBe("PENDING");
    expect(turn.proposal?.warningMessage).toContain("large valuation swing");

    // Verify DB was NOT mutated yet!
    const afterPropose = await prisma.holding.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(afterPropose.currentValueInrPaise).toBe(beforeVal);

    // 2. Commit via explicit HITL approval
    const committed = await executeWealthTool(prisma, userId, "commit_proposal", {
      proposalId: turn.proposal!.id,
    });
    expect(committed.status).toBe("COMMITTED");

    const afterCommit = await prisma.holding.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(afterCommit.currentValueInrPaise).toBe(95000000n); // ₹9,50,000.00
  });

  it("auto-proposes creating HDFC Savings and Diamond Jewellery for a brand-new user with 0 holdings, and applies monthly SIPs", async () => {
    const freshUser = await prisma.user.create({
      data: {
        email: "rishu-new@networthdeck.app",
        name: "Rishu",
        passwordHash: "scrypt$00$00",
      },
    });

    // 1. Brand-new user says "update hdfc savings to 20k for this month"
    const turn1 = await runWealthAgent(
      prisma,
      freshUser.id,
      "update hdfc savings to 20k for this month",
      undefined,
      "en"
    );
    expect(turn1.proposal).toBeTruthy();
    expect(turn1.proposal?.payload.proposalType).toBe("CREATE_HOLDING");
    expect(turn1.proposal?.payload.newHolding?.assetClass).toBe("CASH_BANK");
    expect(turn1.proposal?.payload.newHolding?.openingNativeAmountMinor).toBe("2000000");

    // Approve & commit -> holding now exists with ₹20,000
    await executeWealthTool(prisma, freshUser.id, "commit_proposal", {
      proposalId: turn1.proposal!.id,
    });
    const createdHdfc = await prisma.holding.findFirstOrThrow({
      where: { userId: freshUser.id, assetClass: "CASH_BANK" },
    });
    expect(createdHdfc.currentValueInrPaise).toBe(2000000n);

    // 2. Diamond jewellery purchase auto-proposes CREATE_HOLDING
    const turn2 = await runWealthAgent(
      prisma,
      freshUser.id,
      "bought 60k diamond jewellery",
      undefined,
      "en"
    );
    expect(turn2.proposal?.payload.proposalType).toBe("CREATE_HOLDING");
    expect(turn2.proposal?.payload.newHolding?.assetClass).toBe("ALTERNATIVES");

    // 3. Configure monthly SIP and apply via propose_apply_monthly_sips + commit
    await prisma.holding.update({
      where: { id: createdHdfc.id },
      data: { monthlyContributionPaise: 2000000n },
    });
    const sipTurn = await runWealthAgent(
      prisma,
      freshUser.id,
      "apply my monthly sips",
      undefined,
      "en"
    );
    expect(sipTurn.proposal?.payload.proposalType).toBe("VALUATION_UPDATE");
    expect(sipTurn.proposal?.payload.netWorthDeltaFormatted).toBe("+₹20,000");
    await executeWealthTool(prisma, freshUser.id, "commit_proposal", {
      proposalId: sipTurn.proposal!.id,
    });
    const updatedHdfc = await prisma.holding.findUniqueOrThrow({
      where: { id: createdHdfc.id },
    });
    expect(updatedHdfc.currentValueInrPaise).toBe(4000000n); // ₹20k + ₹20k = ₹40k
  });
});

describe("Broker CSV ETL & SHA-256 Deduplication", () => {
  it("detects Zerodha Kite CSV, previews accurately, commits, and flags duplicate uploads", async () => {
    const zerodhaCsv = [
      "Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L,Net chg.",
      "INFY,20,1400,1900,38000,10000,35.71",
      "SGBDEC31,10,6200,7600,76000,14000,22.58",
    ].join("\n");

    const preview1 = await previewPortfolioCsv(
      prisma,
      userId,
      zerodhaCsv,
      "kite-holdings.csv",
      "2026-12-28",
      false
    );
    expect(preview1.brokerFormat).toBe("ZERODHA_KITE");
    expect(preview1.duplicateFileWarning).toBeNull();
    expect(preview1.rowCount).toBe(2);
    expect(preview1.rows[1].assetClass).toBe("GOLD"); // SGB auto-classified as GOLD

    const commit = await commitPortfolioCsv(
      prisma,
      userId,
      zerodhaCsv,
      "kite-holdings.csv",
      "2026-12-28",
      false
    );
    expect(commit.committedCount).toBe(2);

    // Re-uploading the exact same CSV triggers SHA-256 duplicate warning
    const preview2 = await previewPortfolioCsv(
      prisma,
      userId,
      zerodhaCsv,
      "kite-holdings.csv",
      "2026-12-28",
      false
    );
    expect(preview2.duplicateFileWarning).toContain("previously imported");
    expect(preview2.updateCount).toBe(2);
  });
});
