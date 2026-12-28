import { PrismaClient } from "@prisma/client";
import {
  executeWealthTool,
  WEALTH_TOOLS,
  WealthProposalPayload,
} from "./tools";
import { formatLocalDate } from "@/lib/dates";
import {
  getLocaleMeta,
  isSupportedLocale,
  localizeAssetClass,
} from "@/lib/i18n/registry";

const DEVANAGARI_RE = /[\u0900-\u097F]/;

export interface ExecutedToolTrace {
  name: string;
  durationMs: number;
  ok: boolean;
}

export interface AgentTurnResult {
  threadId: string;
  reply: string;
  provider: "gemini" | "local-fallback";
  model: string;
  latencyMs: number;
  toolTraces: ExecutedToolTrace[];
  proposal: {
    id: string;
    status: string;
    payload: WealthProposalPayload;
    warningMessage: string | null;
  } | null;
}

/**
 * Code-level HITL enforcement: direct write commit tools are excluded from the
 * in-app LLM declaration set AND blocked at execution time so prompt injection
 * can never bypass explicit user approval.
 */
export const IN_APP_LLM_BLOCKED_TOOLS = new Set(["commit_proposal"]);

function buildSystemInstruction(today: string, locale?: string): string {
  const activeLocale = isSupportedLocale(locale) ? locale : "en";
  const localeMeta = getLocaleMeta(activeLocale);
  const languageRule =
    activeLocale === "hi"
      ? `6. LANGUAGE: The user's interface is set to Hindi (हिन्दी). Reply in clear, everyday Hindi (Devanagari script). Keep ₹ amounts in standard digits (e.g. ₹1.15Cr, ₹18,95,000) and pass canonical English arguments to backend tools.`
      : `6. LANGUAGE: Reply in ${localeMeta.englishName} by default, or match the user's language (including Hindi/Hinglish) if they write in another language. Always pass canonical English arguments to backend tools.`;

  return `You are NetWorthDeck AI, an India-first personal wealth & balance-sheet intelligence assistant (INR ₹ base + multi-currency support).
Today's date is ${today} (IST).

STRICT RULES:
1. NEVER invent or estimate balances, net worth, percentages, or projections. ALWAYS call backend tools to retrieve deterministic BigInt calculations.
2. For ANY request to update a balance, log savings/SIPs, record a gold/diamond/asset purchase, add a holding, create a goal, or change allocation targets:
   - Call list_holdings ONCE to check existing holdings (never call list_holdings repeatedly).
   - If the holding ALREADY exists:
     - Call propose_valuation_update with mode="set" when user gives a new total balance (e.g. "update HDFC to 4.2L") or mode="add" when user adds savings, an SIP installment, or a new gold/diamond purchase (e.g. "add 20k savings to HDFC", "bought 50k gold").
   - If the holding does NOT exist yet (including when list_holdings is empty for a brand-new user saying "update hdfc savings to 20k", "bought 60k diamond jewellery", or "start 15k nifty 50 sip"):
     - IMMEDIATELY call propose_create_holding with the right Indian assetClass (CASH_BANK for HDFC/ICICI/SBI/Axis/Kotak savings, EQUITY_DOMESTIC for Indian stocks/MF/SIPs, GOLD for gold/SGB/gold jewellery, ALTERNATIVES for diamonds/precious gems/ESOPs, FIXED_INCOME for FD/RD, RETIREMENT for EPF/PPF/NPS, HOME_LOAN/VEHICLE_LOAN/CREDIT_CARD for liabilities) and openingAmount so they get a 1-click Approve & Save card!
   - If the user asks to apply their monthly SIPs or recurring savings, call propose_apply_monthly_sips.
   - NEVER claim a change is saved until the user clicks "Approve & Save" on the HITL confirmation card.
3. For wealth questions ("What is my net worth?", "Why did my net worth change?", "Am I overweight in equity?", "Emergency runway?", "When will I hit ₹2 Cr?"):
   - Call the matching deterministic analytics tool and present crisp bullets with exact Indian-formatted ₹ figures.
4. Explain leveraged real estate transparently: gross property value is an Asset and Home Loan is a Liability; Net Worth = Assets − Liabilities with zero double counting.
5. Keep replies concise, executive, and readable on an iPhone screen.
${languageRule}`;
}

export function toGeminiFunctionDeclarations() {
  return WEALTH_TOOLS.filter((t) => !IN_APP_LLM_BLOCKED_TOOLS.has(t.name)).map((t) => ({
    name: t.name,
    description: t.description,
    parameters: {
      type: "OBJECT",
      properties: Object.fromEntries(
        Object.entries(t.parameters.properties).map(([k, v]) => {
          const prop = v as Record<string, unknown>;
          const mapped: Record<string, unknown> = {
            type: String(prop.type ?? "string").toUpperCase(),
            ...(prop.description ? { description: prop.description } : {}),
            ...(prop.enum ? { enum: prop.enum } : {}),
          };
          if (prop.items) {
            const items = prop.items as Record<string, unknown>;
            mapped.items = {
              type: String(items.type ?? "object").toUpperCase(),
              ...(items.properties
                ? {
                    properties: Object.fromEntries(
                      Object.entries(items.properties as Record<string, Record<string, unknown>>).map(
                        ([ik, iv]) => [
                          ik,
                          {
                            type: String(iv.type ?? "string").toUpperCase(),
                            ...(iv.description ? { description: iv.description } : {}),
                          },
                        ]
                      )
                    ),
                  }
                : {}),
              ...(items.required ? { required: items.required } : {}),
            };
          }
          return [k, mapped];
        })
      ),
      ...(t.parameters.required ? { required: t.parameters.required } : {}),
    },
  }));
}

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

async function runGeminiLoop(
  db: PrismaClient,
  userId: string,
  threadId: string,
  history: Array<{ role: string; content: string }>,
  userMessage: string,
  apiKey: string,
  model: string,
  locale?: string
) {
  const today = formatLocalDate();
  const contents: GeminiContent[] = history.slice(-10).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  contents.push({ role: "user", parts: [{ text: userMessage }] });

  const toolTraces: ExecutedToolTrace[] = [];
  let createdProposalId: string | null = null;
  let finalReply = "";

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  for (let round = 0; round < 5; round++) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemInstruction(today, locale) }] },
        contents,
        tools: [{ functionDeclarations: toGeminiFunctionDeclarations() }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const parts: GeminiPart[] = data.candidates?.[0]?.content?.parts ?? [];
    const functionCalls = parts.filter((p) => p.functionCall);

    if (functionCalls.length === 0) {
      finalReply = parts
        .map((p) => p.text ?? "")
        .join("\n")
        .trim();
      break;
    }

    contents.push({ role: "model", parts });

    const responseParts: GeminiPart[] = [];
    for (const fcPart of functionCalls) {
      const call = fcPart.functionCall!;
      const t0 = Date.now();
      if (IN_APP_LLM_BLOCKED_TOOLS.has(call.name)) {
        toolTraces.push({ name: call.name, durationMs: 0, ok: false });
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: {
              error:
                "Blocked by HITL policy: direct commits require explicit user click on the approval card.",
            },
          },
        });
        continue;
      }

      try {
        const result = await executeWealthTool(
          db,
          userId,
          call.name,
          call.args ?? {},
          { threadId }
        );
        toolTraces.push({ name: call.name, durationMs: Date.now() - t0, ok: true });
        if (call.name.startsWith("propose_") && typeof result.proposalId === "string") {
          createdProposalId = result.proposalId;
        }
        responseParts.push({
          functionResponse: { name: call.name, response: result },
        });
      } catch (err) {
        toolTraces.push({ name: call.name, durationMs: Date.now() - t0, ok: false });
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: { error: err instanceof Error ? err.message : "Tool failed" },
          },
        });
      }
    }

    contents.push({ role: "user", parts: responseParts });
  }

  if (!finalReply) {
    const useHi = locale === "hi" || DEVANAGARI_RE.test(userMessage);
    finalReply = createdProposalId
      ? useHi
        ? "मैंने यह बदलाव तैयार कर दिया है—कृपया नीचे दिए गए कार्ड की जाँच करें और सेव करने के लिए **पुष्टि करें और सेव करें** दबाएँ।"
        : "I've prepared this update for your review—please verify the confirmation card below and click **Approve & Save**."
      : useHi
        ? "हो गया! कोई और जानकारी चाहिए तो पूछें।"
        : "Done! Let me know if you'd like to analyze another part of your balance sheet.";
  }

  return { reply: finalReply, toolTraces, createdProposalId };
}

/**
 * Parses Indian shorthand amounts like "₹4.2L", "18.5 lakh", "1.5Cr", "2 crore", "$15,500", "420000".
 */
export function parseIndianShorthandAmount(text: string): number | null {
  const crMatch = text.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:(?:cr|crore)\b|करोड़)/i);
  if (crMatch) return Number(crMatch[1]) * 1_00_00_000;

  const lakhMatch = text.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:(?:l|lac|lakh|lakhs)\b|लाख)/i);
  if (lakhMatch) return Number(lakhMatch[1]) * 1_00_000;

  const kMatch = text.match(/(?:₹|rs\.?|inr|\$)?\s*(\d+(?:\.\d+)?)\s*(?:(?:k|thousand)\b|हज़ार)/i);
  if (kMatch) return Number(kMatch[1]) * 1_000;

  const plainMatch = text.match(/(?:₹|rs\.?|inr|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
  if (plainMatch) {
    const val = Number(plainMatch[1].replace(/,/g, ""));
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

/**
 * Deterministic offline wealth router (powers zero-key localhost dev, CI, and golden AI evals).
 */
export async function runLocalDeterministicWealthAgent(
  db: PrismaClient,
  userId: string,
  threadId: string,
  userMessage: string,
  locale?: string
) {
  const text = userMessage.trim();
  const lower = text.toLowerCase();
  const useHi = locale === "hi" || DEVANAGARI_RE.test(text);
  const toolTraces: ExecutedToolTrace[] = [];
  let createdProposalId: string | null = null;

  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const t0 = Date.now();
    const res = await executeWealthTool(db, userId, name, args, { threadId });
    toolTraces.push({ name, durationMs: Date.now() - t0, ok: true });
    return res;
  };

  // 0. Apply monthly SIPs / recurring savings
  if (
    /\b(apply|run|post)\b.*\b(sip|sips|monthly savings|recurring)\b/i.test(lower) ||
    lower.includes("add my monthly sip")
  ) {
    const res = (await callTool("propose_apply_monthly_sips")) as {
      proposalId?: string;
      proposal?: WealthProposalPayload;
      message?: string;
    };
    if (res.proposalId && res.proposal) {
      createdProposalId = res.proposalId;
      return {
        reply: useHi
          ? `मैंने आपके मासिक SIP और बचत का अपडेट तैयार कर दिया है (नेट वर्थ प्रभाव: **${res.proposal.netWorthDeltaFormatted}**)। नीचे **पुष्टि करें और सेव करें** दबाएँ।`
          : `I've prepared your monthly savings & SIP top-up (${res.proposal.items?.length ?? 0} holdings, Net Worth impact: **${res.proposal.netWorthDeltaFormatted}**). Click **Approve & Save** below.`,
        toolTraces,
        createdProposalId,
      };
    }
    return {
      reply:
        res.message ??
        "Set a Monthly SIP / Recurring Savings amount on any holding first, then you can apply all of them in 1 click!",
      toolTraces,
      createdProposalId,
    };
  }

  // 1. Natural-language valuation update, deposit, or auto-create ("update HDFC to ₹4.2L", "bought 50k diamond jewellery")
  if (
    /\b(update|set|change|record|log|add|bought|purchased|invested|deposit|saved|saving)\b/i.test(lower) ||
    /अपडेट|बदल|बैलेंस.*करो|खरीदा|जमा/.test(text)
  ) {
    const amount = parseIndianShorthandAmount(text);
    if (amount !== null) {
      const listRes = (await callTool("list_holdings")) as {
        holdings: Array<{ name: string; institution: string }>;
      };
      const isAddIntent = /\b(add|bought|purchased|deposit|saved|saving|more|extra)\b/i.test(lower);

      let matched: { name: string; institution: string } | null = null;
      let bestScore = 0;
      for (const h of listRes.holdings) {
        const nameLower = h.name.toLowerCase();
        if (lower.includes(nameLower)) {
          const score = 100 + nameLower.length;
          if (score > bestScore) {
            bestScore = score;
            matched = h;
          }
          continue;
        }
        const tokens = nameLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
        const tokenHits = tokens.reduce((acc, tok) => acc + (lower.includes(tok) ? 1 : 0), 0);
        const instHit = h.institution && lower.includes(h.institution.toLowerCase()) ? 0.5 : 0;
        const score = tokenHits + instHit;
        if (score > bestScore) {
          bestScore = score;
          matched = h;
        }
      }

      if (matched) {
        const propRes = (await callTool("propose_valuation_update", {
          updates: [
            {
              holdingName: matched.name,
              amount,
              mode: isAddIntent ? "add" : "set",
            },
          ],
        })) as {
          proposalId: string;
          proposal: WealthProposalPayload;
          warningMessage: string | null;
        };
        createdProposalId = propRes.proposalId;
        const item = propRes.proposal.items?.[0];
        return {
          reply: useHi
            ? `मैंने **${item?.holdingName}** का बैलेंस **${item?.previousValueFormatted}** से **${item?.newValueFormatted}** करने का प्रस्ताव तैयार किया है (नेट वर्थ प्रभाव: **${propRes.proposal.netWorthDeltaFormatted}**)। सेव करने के लिए नीचे **पुष्टि करें और सेव करें** दबाएँ।`
            : `I've prepared a valuation update for **${item?.holdingName}** (${item?.previousValueFormatted} → **${item?.newValueFormatted}**, Net Worth impact: **${propRes.proposal.netWorthDeltaFormatted}**). Review the card below and click **Approve & Save**.`,
          toolTraces,
          createdProposalId,
        };
      }

      // Holding doesn't exist yet -> infer class & auto-propose creating it!
      let inferredClass = "CASH_BANK";
      let inferredName = "Savings Account";
      let inferredInst = "";
      let inferredSide: "ASSET" | "LIABILITY" = "ASSET";
      if (/diamond|gem|jewel/i.test(lower)) {
        inferredClass = /gold/i.test(lower) ? "GOLD" : "ALTERNATIVES";
        inferredName = /diamond/i.test(lower) ? "Diamond Jewellery" : "Gold Jewellery";
      } else if (/gold|sgb/i.test(lower)) {
        inferredClass = "GOLD";
        inferredName = /sgb/i.test(lower) ? "Sovereign Gold Bonds" : "Gold Holdings";
      } else if (/sip|nifty|mutual|fund|zerodha|groww|stock|equity/i.test(lower)) {
        inferredClass = "EQUITY_DOMESTIC";
        inferredName = /nifty/i.test(lower)
          ? "Nifty 50 Index SIP"
          : /sip/i.test(lower)
            ? "Mutual Fund SIP"
            : "Indian Equity Portfolio";
      } else if (/epf|ppf|nps/i.test(lower)) {
        inferredClass = "RETIREMENT";
        inferredName = /ppf/i.test(lower) ? "PPF Account" : /nps/i.test(lower) ? "NPS Tier I" : "EPF Account";
      } else if (/fd|fixed deposit|rd|recurring/i.test(lower)) {
        inferredClass = "FIXED_INCOME";
        inferredName = /rd|recurring/i.test(lower) ? "Recurring Deposit (RD)" : "Fixed Deposit (FD)";
      } else if (/loan|credit card/i.test(lower)) {
        inferredSide = "LIABILITY";
        inferredClass = /home/i.test(lower)
          ? "HOME_LOAN"
          : /car|vehicle/i.test(lower)
            ? "VEHICLE_LOAN"
            : /credit card/i.test(lower)
              ? "CREDIT_CARD"
              : "PERSONAL_LOAN";
        inferredName = /home/i.test(lower)
          ? "Home Loan"
          : /car/i.test(lower)
            ? "Car Loan"
            : "Credit Card Balance";
      } else if (/hdfc|icici|sbi|axis|kotak|savings|bank/i.test(lower)) {
        inferredClass = "CASH_BANK";
        const bank = lower.match(/\b(hdfc|icici|sbi|axis|kotak)\b/i)?.[1]?.toUpperCase();
        inferredInst = bank ? `${bank} Bank` : "Bank";
        inferredName = bank ? `${bank} Savings` : "Bank Savings";
      }

      const createRes = (await callTool("propose_create_holding", {
        side: inferredSide,
        assetClass: inferredClass,
        name: inferredName,
        institution: inferredInst,
        openingAmount: amount,
      })) as { proposalId: string; proposal: WealthProposalPayload };
      createdProposalId = createRes.proposalId;
      return {
        reply: useHi
          ? `आपके खाते में **${inferredName}** अभी मौजूद नहीं है, इसलिए मैंने इसे **${createRes.proposal.newHolding?.openingValueFormatted}** के साथ जोड़ने का प्रस्ताव तैयार किया है। सेव करने के लिए **पुष्टि करें और सेव करें** दबाएँ।`
          : `You didn't have **${inferredName}** yet, so I prepared a proposal to add it with an opening balance of **${createRes.proposal.newHolding?.openingValueFormatted}**. Click **Approve & Save** below to add it to your balance sheet!`,
        toolTraces,
        createdProposalId,
      };
    }
  }

  // 2. Attribution / Why did my net worth change?
  if (
    lower.includes("why") ||
    lower.includes("change") ||
    lower.includes("grow") ||
    lower.includes("quarter") ||
    lower.includes("compare") ||
    text.includes("क्यों बढ़ा") ||
    text.includes("बदलाव") ||
    text.includes("तुलना")
  ) {
    const cmp = (await callTool("compare_net_worth_change")) as {
      fromDate: string;
      toDate: string;
      startNetWorthFormatted: string;
      endNetWorthFormatted: string;
      totalDeltaFormatted: string;
      attribution: {
        trackedContributionsFormatted: string;
        trackedMarketGainsFormatted: string;
        debtPaydownImpactFormatted: string;
      };
      topGainers: Array<{ name: string; impactFormatted: string }>;
    };
    const gainers = cmp.topGainers
      .slice(0, 3)
      .map((g) => `• **${g.name}:** ${g.impactFormatted}`)
      .join("\n");
    return {
      reply: useHi
        ? `**नेट वर्थ बदलाव (${cmp.fromDate} → ${cmp.toDate}):**\n• ${cmp.startNetWorthFormatted} → **${cmp.endNetWorthFormatted}** (**${cmp.totalDeltaFormatted}**)\n• ट्रैक किया गया नया निवेश: ${cmp.attribution.trackedContributionsFormatted}\n• मार्केट / FX लाभ: ${cmp.attribution.trackedMarketGainsFormatted}\n• कर्ज़ भुगतान प्रभाव: ${cmp.attribution.debtPaydownImpactFormatted}\n\n**प्रमुख योगदानकर्ता:**\n${gainers || "• कोई बड़ा बदलाव नहीं"}`
        : `**Net Worth Attribution (${cmp.fromDate} → ${cmp.toDate}):**\n• ${cmp.startNetWorthFormatted} → **${cmp.endNetWorthFormatted}** (**${cmp.totalDeltaFormatted}**)\n• Tracked New Contributions: ${cmp.attribution.trackedContributionsFormatted}\n• Market & FX Appreciation: ${cmp.attribution.trackedMarketGainsFormatted}\n• Debt Paydown Boost: ${cmp.attribution.debtPaydownImpactFormatted}\n\n**Top Drivers:**\n${gainers || "• No major movers in this window."}`,
      toolTraces,
      createdProposalId,
    };
  }

  // 3. Asset allocation & rebalancing
  if (
    lower.includes("allocation") ||
    lower.includes("rebalance") ||
    lower.includes("drift") ||
    lower.includes("overweight") ||
    lower.includes("equity") ||
    text.includes("एलोकेशन") ||
    text.includes("रीबैलेंस")
  ) {
    const alloc = (await callTool("analyze_asset_allocation")) as {
      totalAssetsFormatted: string;
      maxDriftPercent: number;
      needsRebalance: boolean;
      rows: Array<{
        assetClass: string;
        label: string;
        actualPercent: number;
        targetPercent: number;
        driftFormatted: string;
        rebalanceAction: string;
        status: string;
      }>;
    };
    const lines = alloc.rows
      .filter((r) => r.actualPercent > 0 || r.targetPercent > 0)
      .slice(0, 6)
      .map(
        (r) =>
          `• **${useHi ? localizeAssetClass(r.assetClass, "hi") : r.label}:** ${r.actualPercent}% vs ${r.targetPercent}% (${r.driftFormatted} · ${r.rebalanceAction})`
      )
      .join("\n");
    return {
      reply: useHi
        ? `**एसेट एलोकेशन जाँच** (कुल संपत्ति: ${alloc.totalAssetsFormatted}, अधिकतम अंतर: ${alloc.maxDriftPercent}%):\n${lines}`
        : `**Asset Allocation & Drift** (Total Assets: ${alloc.totalAssetsFormatted}, max drift ${alloc.maxDriftPercent}%):\n${lines}`,
      toolTraces,
      createdProposalId,
    };
  }

  // 4. Liquidity, emergency runway & debt health
  if (
    lower.includes("liquid") ||
    lower.includes("runway") ||
    lower.includes("emergency") ||
    lower.includes("debt") ||
    lower.includes("loan") ||
    lower.includes("emi") ||
    text.includes("लिक्विड") ||
    text.includes("इमरजेंसी") ||
    text.includes("लोन") ||
    text.includes("कर्ज़")
  ) {
    const ld = (await callTool("check_liquidity_and_debt")) as {
      liquidNetWorthFormatted: string;
      liquidSharePercent: number;
      cashReserveFormatted: string;
      emergencyRunwayMonths: number | null;
      totalLiabilitiesFormatted: string;
      debtToAssetPercent: number;
      weightedAvgLoanAprPercent: number;
      totalMonthlyEmiFormatted: string;
    };
    return {
      reply: useHi
        ? `**लिक्विडिटी और कर्ज़ स्वास्थ्य:**\n• **लिक्विड नेट वर्थ:** ${ld.liquidNetWorthFormatted} (${ld.liquidSharePercent}% लिक्विड)\n• **इमरजेंसी फंड:** ${ld.cashReserveFormatted}${ld.emergencyRunwayMonths !== null ? ` (**${ld.emergencyRunwayMonths} महीने** का बैकअप)` : ""}\n• **कुल कर्ज़:** ${ld.totalLiabilitiesFormatted} (कर्ज़ अनुपात ${ld.debtToAssetPercent}%)\n• **मासिक EMI:** ${ld.totalMonthlyEmiFormatted} (औसत ब्याज दर ${ld.weightedAvgLoanAprPercent}%)`
        : `**Liquidity & Debt Health:**\n• **Liquid Net Worth:** ${ld.liquidNetWorthFormatted} (${ld.liquidSharePercent}% of assets are liquid)\n• **Emergency Cash & FD Reserve:** ${ld.cashReserveFormatted}${ld.emergencyRunwayMonths !== null ? ` (**${ld.emergencyRunwayMonths} months** runway)` : ""}\n• **Total Liabilities:** ${ld.totalLiabilitiesFormatted} (${ld.debtToAssetPercent}% Debt-to-Asset)\n• **Monthly EMI Load:** ${ld.totalMonthlyEmiFormatted} (weighted avg ${ld.weightedAvgLoanAprPercent}% APR)`,
      toolTraces,
      createdProposalId,
    };
  }

  // 5. FIRE / Goal projection
  if (
    lower.includes("fire") ||
    lower.includes("goal") ||
    lower.includes("retire") ||
    lower.includes("project") ||
    lower.includes("when will i hit") ||
    lower.includes("sip") ||
    text.includes("लक्ष्य") ||
    text.includes("करोड़")
  ) {
    const customTarget = parseIndianShorthandAmount(text);
    if (customTarget && customTarget >= 5_00_000) {
      const proj = (await callTool("project_wealth_goal", {
        targetInr: customTarget,
        monthlySipInr: 75000,
        expectedReturnPercent: 11,
      })) as {
        startingCorpusFormatted: string;
        targetFormatted: string;
        monthlySipFormatted: string;
        expectedReturnPercent: number;
        projection: {
          achieved: boolean;
          monthsToGoal: number | null;
          projectedAchievementDate: string | null;
        };
      };
      return {
        reply: useHi
          ? `**वेल्थ लक्ष्य अनुमान (${proj.targetFormatted}):**\n• वर्तमान नेट वर्थ: ${proj.startingCorpusFormatted}\n• ₹75,000/माह SIP और 11% सालाना रिटर्न पर:\n• **अनुमानित समय:** ${proj.projection.achieved ? "लक्ष्य पहले ही पूरा हो चुका है!" : proj.projection.monthsToGoal ? `${proj.projection.monthsToGoal} महीने (~${proj.projection.projectedAchievementDate})` : "40+ वर्ष"}`
          : `**Deterministic Goal Projection (${proj.targetFormatted}):**\n• Starting Net Worth: ${proj.startingCorpusFormatted}\n• Assuming ${proj.monthlySipFormatted}/mo SIP at ${proj.expectedReturnPercent}% p.a.:\n• **Projected ETA:** ${proj.projection.achieved ? "Already achieved!" : proj.projection.monthsToGoal ? `${proj.projection.monthsToGoal} months (~${proj.projection.projectedAchievementDate})` : "40+ years"}`,
        toolTraces,
        createdProposalId,
      };
    }

    const res = (await callTool("project_wealth_goal")) as {
      goals: Array<{
        name: string;
        targetFormatted: string;
        projection: {
          progressPercent: number;
          projectedAchievementDate: string | null;
          onTrackForTargetDate: boolean;
        };
      }>;
    };
    const lines = res.goals
      .map(
        (g) =>
          `• **${g.name}** (${g.targetFormatted}): **${g.projection.progressPercent}%** complete · ETA ${g.projection.projectedAchievementDate ?? "TBD"}`
      )
      .join("\n");
    return {
      reply: useHi
        ? `**आपके वेल्थ लक्ष्य:**\n${lines || "• अभी कोई लक्ष्य नहीं जोड़ा गया है।"}`
        : `**Your Wealth & FIRE Goals:**\n${lines || "• No goals configured yet."}`,
      toolTraces,
      createdProposalId,
    };
  }

  // 6. Stale holdings check
  if (lower.includes("stale") || lower.includes("outdated") || lower.includes("check-in") || lower.includes("checkin")) {
    const st = (await callTool("get_stale_holdings", { minDays: 30 })) as {
      staleCount: number;
      staleHoldings: Array<{ name: string; daysSinceUpdate: number; currentValueFormatted: string }>;
    };
    const body = st.staleHoldings.length
      ? st.staleHoldings
          .map((s) => `• **${s.name}** (${s.currentValueFormatted}) — ${s.daysSinceUpdate} days ago`)
          .join("\n")
      : useHi
        ? "सभी खाते पिछले 30 दिनों के भीतर अपडेट किए गए हैं!"
        : "All active holdings have been updated within the last 30 days!";
    return {
      reply: `${useHi ? "**अपडेट जाँच:**" : "**Stale Holdings Check:**"}\n${body}`,
      toolTraces,
      createdProposalId,
    };
  }

  // 7. Default: Net Worth Summary
  const sum = (await callTool("get_net_worth_summary")) as {
    kpis: {
      netWorthFormatted: string;
      totalAssetsFormatted: string;
      totalLiabilitiesFormatted: string;
      liquidNetWorthFormatted: string;
      debtToAssetPercent: number;
      emergencyRunwayMonths: number | null;
    };
    assetBreakdown: Array<{ assetClass: string; label: string; amountFormatted: string; percent: number }>;
  };
  const topClasses = sum.assetBreakdown
    .slice(0, 4)
    .map(
      (c) =>
        `• **${useHi ? localizeAssetClass(c.assetClass, "hi") : c.label}:** ${c.amountFormatted} (${c.percent}%)`
    )
    .join("\n");

  return {
    reply: useHi
      ? `**आपकी नेट वर्थ स्थिति:**\n• **कुल नेट वर्थ:** **${sum.kpis.netWorthFormatted}**\n• कुल संपत्ति: ${sum.kpis.totalAssetsFormatted} · कुल कर्ज़: ${sum.kpis.totalLiabilitiesFormatted}\n• लिक्विड नेट वर्थ: ${sum.kpis.liquidNetWorthFormatted} · कर्ज़ अनुपात: ${sum.kpis.debtToAssetPercent}%\n\n**प्रमुख एसेट क्लास:**\n${topClasses}`
      : `**Balance Sheet Snapshot:**\n• **Net Worth:** **${sum.kpis.netWorthFormatted}**\n• Total Assets: ${sum.kpis.totalAssetsFormatted} · Total Liabilities: ${sum.kpis.totalLiabilitiesFormatted}\n• Liquid Net Worth: ${sum.kpis.liquidNetWorthFormatted} · Debt-to-Asset: ${sum.kpis.debtToAssetPercent}%\n\n**Top Asset Classes:**\n${topClasses}`,
    toolTraces,
    createdProposalId,
  };
}

/**
 * Main Wealth AI entry point: persists thread memory, calls Gemini (with automatic
 * deterministic fallback), and records AgentRunLog telemetry.
 */
export async function runWealthAgent(
  db: PrismaClient,
  userId: string,
  userMessage: string,
  threadId?: string,
  locale?: string
): Promise<AgentTurnResult> {
  const startedAt = Date.now();

  let thread = threadId
    ? await db.chatThread.findFirst({ where: { id: threadId, userId } })
    : null;
  if (!thread) {
    thread = await db.chatThread.create({
      data: { userId, title: userMessage.slice(0, 50) || "Wealth Assistant" },
    });
  }

  const history = await db.chatMessage.findMany({
    where: { threadId: thread.id },
    orderBy: { createdAt: "asc" },
    take: 16,
  });

  await db.chatMessage.create({
    data: { threadId: thread.id, role: "user", content: userMessage },
  });

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  let provider: "gemini" | "local-fallback" = "local-fallback";
  let usedModel = "networthdeck-deterministic-v1";
  let reply = "";
  let toolTraces: ExecutedToolTrace[] = [];
  let createdProposalId: string | null = null;
  let status: "OK" | "ERROR" = "OK";

  try {
    if (apiKey) {
      try {
        const res = await runGeminiLoop(
          db,
          userId,
          thread.id,
          history,
          userMessage,
          apiKey,
          model,
          locale
        );
        provider = "gemini";
        usedModel = model;
        reply = res.reply;
        toolTraces = res.toolTraces;
        createdProposalId = res.createdProposalId;
      } catch (err) {
        console.warn(
          "[networthdeck-ai] Gemini failed, using deterministic fallback:",
          err instanceof Error ? err.message : "unknown"
        );
        const fb = await runLocalDeterministicWealthAgent(
          db,
          userId,
          thread.id,
          userMessage,
          locale
        );
        reply = fb.reply;
        toolTraces = fb.toolTraces;
        createdProposalId = fb.createdProposalId;
      }
    } else {
      const fb = await runLocalDeterministicWealthAgent(
        db,
        userId,
        thread.id,
        userMessage,
        locale
      );
      reply = fb.reply;
      toolTraces = fb.toolTraces;
      createdProposalId = fb.createdProposalId;
    }
  } catch (err) {
    status = "ERROR";
    reply =
      err instanceof Error
        ? `Sorry, I ran into an error: ${err.message}`
        : "Unexpected AI error.";
  }

  const latencyMs = Date.now() - startedAt;

  await db.chatMessage.create({
    data: {
      threadId: thread.id,
      role: "assistant",
      content: reply,
      toolCallsJson: JSON.stringify(toolTraces),
      proposalId: createdProposalId,
    },
  });

  await db.chatThread.update({
    where: { id: thread.id },
    data: { updatedAt: new Date() },
  });

  await db.agentRunLog.create({
    data: {
      userId,
      source: "IN_APP_CHAT",
      provider,
      model: usedModel,
      toolNames: JSON.stringify(toolTraces.map((t) => t.name)),
      latencyMs,
      status,
    },
  });

  let proposal: AgentTurnResult["proposal"] = null;
  if (createdProposalId) {
    const p = await db.pendingProposal.findUnique({ where: { id: createdProposalId } });
    if (p) {
      proposal = {
        id: p.id,
        status: p.status,
        payload: JSON.parse(p.payloadJson) as WealthProposalPayload,
        warningMessage: p.warningMessage,
      };
    }
  }

  return {
    threadId: thread.id,
    reply,
    provider,
    model: usedModel,
    latencyMs,
    toolTraces,
    proposal,
  };
}
