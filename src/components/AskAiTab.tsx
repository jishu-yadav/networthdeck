"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  Send,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface ChatProposal {
  id: string;
  status: string;
  warningMessage: string | null;
  payload: {
    proposalType: string;
    summaryTitle: string;
    valuationDate?: string;
    netWorthDeltaFormatted?: string;
    items?: Array<{
      holdingName: string;
      previousValueFormatted: string;
      newValueFormatted: string;
      deltaFormatted: string;
    }>;
    newHolding?: {
      name: string;
      side: string;
      assetClass: string;
      institution?: string;
      openingValueFormatted: string;
      monthlyContributionFormatted?: string | null;
    };
    goal?: {
      name: string;
      targetFormatted: string;
      monthlyContributionFormatted: string;
    };
  };
}

interface ChatMsg {
  id: string;
  role: string;
  content: string;
  toolTraces?: Array<{ name: string; durationMs: number; ok: boolean }>;
  proposal?: ChatProposal | null;
}

interface AskAiTabProps {
  onRefresh: () => void;
}

export function AskAiTab({ onRefresh }: AskAiTabProps) {
  const { t, locale } = useI18n();
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const quickPrompts =
    locale === "hi"
      ? [
          "मेरी नेट वर्थ स्थिति बताओ",
          "HDFC Savings में ₹20,000 जोड़ो",
          "₹50,000 गोल्ड ज्वेलरी खरीदी",
          "एसेट एलोकेशन और रीबैलेंस जाँचो",
          "लिक्विडिटी और इमरजेंसी फंड बताओ",
        ]
      : [
          "Add ₹20k to HDFC Savings",
          "Bought ₹50k Gold Jewellery",
          "Apply my monthly SIPs & savings",
          "Why did my net worth change this quarter?",
          "Check my asset allocation drift & rebalance",
        ];

  const renderFormattedContent = (text: string) => {
    const lines = text.split("\n");
    return lines.map((line, i) => {
      const cleaned = line.replace(/^\s*[\*\-]\s+/, "• ");
      const parts = cleaned.split(/(\*\*[^*]+\*\*)/g);
      return (
        <div key={i} className={cleaned === "" ? "h-2" : ""}>
          {parts.map((part, j) =>
            part.startsWith("**") && part.endsWith("**") ? (
              <strong key={j} className="font-semibold">
                {part.slice(2, -2)}
              </strong>
            ) : (
              <React.Fragment key={j}>{part}</React.Fragment>
            )
          )}
        </div>
      );
    });
  };

  useEffect(() => {
    fetch("/api/v1/ai/chat")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.activeThreadId) setThreadId(data.activeThreadId);
        if (Array.isArray(data?.messages)) setMessages(data.messages);
      })
      .catch(() => {});
  }, []);

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;
    setInput("");
    setSending(true);

    const tempId = `tmp-${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempId, role: "user", content }]);

    try {
      const res = await fetch("/api/v1/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, threadId, locale }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI request failed");
      if (data.threadId) setThreadId(data.threadId);
      setMessages((prev) => [
        ...prev,
        {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          toolTraces: data.toolTraces,
          proposal: data.proposal,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Error contacting AI.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const resolveProposal = async (proposalId: string, action: "approve" | "reject") => {
    setResolvingId(proposalId);
    try {
      const res = await fetch(`/api/v1/ai/proposals/${proposalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const nextStatus = action === "approve" ? "APPROVED" : "REJECTED";
        setMessages((prev) =>
          prev.map((m) =>
            m.proposal?.id === proposalId
              ? { ...m, proposal: { ...m.proposal, status: nextStatus } }
              : m
          )
        );
        if (action === "approve") onRefresh();
      }
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-emerald-600 text-white">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.ai.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.ai.subtitle}
            </p>
          </div>
        </div>

        {/* Quick prompts */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={sending}
              onClick={() => sendMessage(prompt)}
              className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Sparkles className="mr-1 inline h-3 w-3 text-emerald-500" />
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages */}
      <div className="min-h-[340px] max-h-[55dvh] space-y-3 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        {messages.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-slate-500">
            <Bot className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-700" />
            <p className="max-w-xs">
              Ask any question about your balance sheet, asset allocation drift, emergency runway, FIRE ETA, or update valuations safely with HITL approval.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:max-w-[80%] ${
                  m.role === "user"
                    ? "bg-slate-900 text-white dark:bg-emerald-600"
                    : "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                }`}
              >
                {renderFormattedContent(m.content)}
              </div>

              {/* Tool execution transparency pills */}
              {m.toolTraces && m.toolTraces.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.toolTraces.map((tr, idx) => (
                    <span
                      key={`${tr.name}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    >
                      <Wrench className="h-2.5 w-2.5" />
                      {tr.name} ({tr.durationMs}ms)
                    </span>
                  ))}
                </div>
              )}

              {/* Interactive HITL Approval Card */}
              {m.proposal && (
                <div className="mt-2 w-full max-w-md rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-900 dark:text-emerald-200">
                      {m.proposal.status === "PENDING"
                        ? t.ai.pendingApproval
                        : m.proposal.status === "APPROVED"
                          ? t.ai.approved
                          : t.ai.discarded}
                    </span>
                    {m.proposal.payload.netWorthDeltaFormatted && (
                      <span className="rounded-md bg-white px-2 py-0.5 tabular-nums font-bold text-emerald-700 dark:bg-slate-900 dark:text-emerald-300">
                        ΔNW: {m.proposal.payload.netWorthDeltaFormatted}
                      </span>
                    )}
                  </div>

                  <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {m.proposal.payload.summaryTitle}
                  </p>

                  {m.proposal.payload.items && (
                    <div className="mt-2 space-y-1">
                      {m.proposal.payload.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5 tabular-nums dark:bg-slate-900/70"
                        >
                          <span className="font-medium">{item.holdingName}</span>
                          <span>
                            {item.previousValueFormatted} →{" "}
                            <strong>{item.newValueFormatted}</strong> ({item.deltaFormatted})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.proposal.payload.newHolding && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-2 tabular-nums dark:bg-slate-900/70">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {m.proposal.payload.newHolding.name}
                        </span>
                        <span className="ml-1.5 text-[10px] text-slate-500">
                          {m.proposal.payload.newHolding.assetClass.replace(/_/g, " ")}
                          {m.proposal.payload.newHolding.institution
                            ? ` · ${m.proposal.payload.newHolding.institution}`
                            : ""}
                        </span>
                      </div>
                      <div className="text-right">
                        <strong className="text-emerald-700 dark:text-emerald-300">
                          {m.proposal.payload.newHolding.openingValueFormatted}
                        </strong>
                        {m.proposal.payload.newHolding.monthlyContributionFormatted && (
                          <div className="text-[10px] text-slate-500">
                            +{m.proposal.payload.newHolding.monthlyContributionFormatted}/mo SIP
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {m.proposal.payload.goal && (
                    <div className="mt-2 flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5 tabular-nums dark:bg-slate-900/70">
                      <span className="font-medium">{m.proposal.payload.goal.name}</span>
                      <strong>{m.proposal.payload.goal.targetFormatted}</strong>
                    </div>
                  )}

                  {m.proposal.warningMessage && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-100/80 px-2.5 py-1.5 text-[11px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{m.proposal.warningMessage}</span>
                    </div>
                  )}

                  {m.proposal.status === "PENDING" && (
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={resolvingId === m.proposal.id}
                        onClick={() => resolveProposal(m.proposal!.id, "approve")}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t.ai.approveAndSave}
                      </button>
                      <button
                        type="button"
                        disabled={resolvingId === m.proposal.id}
                        onClick={() => resolveProposal(m.proposal!.id, "reject")}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        <X className="h-3.5 w-3.5" />
                        {t.ai.discard}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.ai.placeholder}
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">{t.ai.send}</span>
        </button>
      </form>
    </div>
  );
}
