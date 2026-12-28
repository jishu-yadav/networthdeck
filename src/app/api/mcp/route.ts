import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db/prisma";
import { requireUser } from "@/server/modules/auth/auth.service";
import { executeWealthTool, WEALTH_TOOLS } from "@/server/ai/tools";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const MCP_SERVER_INFO = {
  name: "networthdeck-wealth-mcp",
  version: "1.0.0",
};

const MCP_PROMPTS = [
  {
    name: "monthly_wealth_checkin",
    description:
      "Guided 60-second monthly Net Worth check-in: checks stale holdings, asks for updated balances across banks, Zerodha/MF, US RSUs, EPF/PPF, gold, and loans, prepares a batch HITL proposal, and commits only after explicit confirmation.",
    arguments: [],
  },
  {
    name: "quarterly_portfolio_review",
    description:
      "Runs a complete balance-sheet review: Net Worth summary, 3-month contribution vs market-gain attribution, asset allocation drift & rebalancing moves, emergency runway & debt audit, and FIRE goal ETA.",
    arguments: [],
  },
];

function rpcResult(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function rpcError(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status }
  );
}

/**
 * GET /api/mcp — Discovery metadata for Streamable HTTP MCP clients.
 */
export async function GET() {
  return NextResponse.json({
    ...MCP_SERVER_INFO,
    protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
    auth: "Authorization: Bearer nwd_... (generate in NetWorthDeck → Settings)",
    toolsCount: WEALTH_TOOLS.length,
    promptsCount: MCP_PROMPTS.length,
  });
}

/**
 * POST /api/mcp — Standards-compliant JSON-RPC 2.0 MCP endpoint sharing
 * the exact same Zod-validated wealth tool registry as the in-app AI Assistant.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`mcp:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32005, message: "Rate limit exceeded" } },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  let body: {
    jsonrpc?: string;
    id?: unknown;
    method?: string;
    params?: Record<string, unknown>;
  };
  try {
    body = await req.json();
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON", 400);
  }

  const { id, method, params } = body;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2024-11-05",
      serverInfo: MCP_SERVER_INFO,
      capabilities: {
        tools: {},
        prompts: {},
      },
    });
  }

  if (method === "notifications/initialized") {
    return new NextResponse(null, { status: 202 });
  }

  if (method === "ping") {
    return rpcResult(id, {});
  }

  let user;
  try {
    user = await requireUser();
  } catch {
    return rpcError(
      id,
      -32001,
      "Unauthorized. Provide Authorization: Bearer nwd_... header generated in NetWorthDeck Settings.",
      401
    );
  }

  if (method === "tools/list") {
    return rpcResult(id, {
      tools: WEALTH_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.parameters,
      })),
    });
  }

  if (method === "prompts/list") {
    return rpcResult(id, { prompts: MCP_PROMPTS });
  }

  if (method === "prompts/get") {
    const promptName = String(params?.name ?? "");
    if (promptName === "monthly_wealth_checkin") {
      return rpcResult(id, {
        description: MCP_PROMPTS[0].description,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Walk me through a 60-second monthly Net Worth check-in. First call list_holdings and get_stale_holdings, ask me for updated balances across my accounts, call propose_valuation_update with the batch changes, show me the before/after Net Worth delta, and only call commit_proposal after I explicitly confirm.",
            },
          },
        ],
      });
    }
    if (promptName === "quarterly_portfolio_review") {
      return rpcResult(id, {
        description: MCP_PROMPTS[1].description,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Run a complete quarterly balance-sheet review using generate_wealth_review, analyze_asset_allocation, and check_liquidity_and_debt. Present exact ₹ INR figures, rebalance moves, emergency runway, and FIRE ETA.",
            },
          },
        ],
      });
    }
    return rpcError(id, -32602, `Unknown prompt: ${promptName}`);
  }

  if (method === "tools/call") {
    const toolName = String(params?.name ?? "");
    const toolArgs = (params?.arguments ?? {}) as Record<string, unknown>;
    const t0 = Date.now();
    try {
      const result = await executeWealthTool(prisma, user.id, toolName, toolArgs);
      await prisma.agentRunLog.create({
        data: {
          userId: user.id,
          source: "MCP",
          provider: "mcp",
          model: "external-mcp-client",
          toolNames: JSON.stringify([toolName]),
          latencyMs: Date.now() - t0,
          status: "OK",
        },
      });
      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      });
    } catch (err) {
      await prisma.agentRunLog.create({
        data: {
          userId: user.id,
          source: "MCP",
          provider: "mcp",
          model: "external-mcp-client",
          toolNames: JSON.stringify([toolName]),
          latencyMs: Date.now() - t0,
          status: "ERROR",
        },
      });
      return rpcResult(id, {
        isError: true,
        content: [
          {
            type: "text",
            text: err instanceof Error ? err.message : "Tool execution failed",
          },
        ],
      });
    }
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
