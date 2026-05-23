"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ExternalLink, AlertTriangle, CheckCircle2, XCircle, AlertOctagon, Shield, Loader2, ArrowRight } from "lucide-react";
import { SidebarLayout } from "@/components/sidebar-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/* ---------- types ---------- */

interface SourceRef {
  quote?: string;
  sourceType?: string;
  sourceId?: string;
  pageNumber?: number;
  paragraphIndex?: number;
  charRange?: string;
  sectionTitle?: string;
}

interface ChecklistEntry {
  id: string;
  category: string;
  item: string;
  severity: "critical" | "major" | "minor" | "info";
  status: "pass" | "fail" | "warning" | "manual";
  basis?: string;
  calculationFormula?: string;
  checkResult?: string;
  sourceRef?: SourceRef;
  sourceQuote?: string;
  affectedProducts?: string[];
  suggestion?: string;
}

interface Blocker {
  id: string;
  item: string;
  reason: string;
  suggestion: string;
}

interface ValidationSummary {
  totalChecks: number;
  passCount: number;
  failCount: number;
  warningCount: number;
  manualCount: number;
  blockerCount: number;
  overallStatus: "pass" | "conditional_pass" | "blocked";
  overallVerdict?: string;
}

interface ValidationResult {
  finalChecklist: ChecklistEntry[];
  blockers: Blocker[];
  summary: ValidationSummary;
}

type ItemStatus = "pending" | "confirmed" | "rejected" | "skipped";

/* ---------- source ref badge ---------- */

function SourceRefBadge({ sourceRef, sourceQuote }: { sourceRef?: SourceRef; sourceQuote?: string }) {
  const quote = sourceRef?.quote || sourceQuote;
  if (!quote && !sourceRef) return <span className="text-[#64748b]">—</span>;
  const tags: string[] = [];
  if (sourceRef?.sourceType) tags.push(sourceRef.sourceType);
  if (sourceRef?.pageNumber) tags.push(`P${sourceRef.pageNumber}`);
  if (sourceRef?.paragraphIndex) tags.push(`¶${sourceRef.paragraphIndex}`);
  if (sourceRef?.sectionTitle) tags.push(sourceRef.sectionTitle);
  if (sourceRef?.charRange) tags.push(`[${sourceRef.charRange}]`);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {quote && <span className="text-blue-300/80 italic text-xs truncate max-w-[200px]" title={quote}>&ldquo;{quote}&rdquo;</span>}
      {tags.length > 0 && (
        <span className="text-[10px] text-blue-400/50 bg-blue-500/10 px-1 rounded">{tags.join(" | ")}</span>
      )}
    </div>
  );
}

/* ---------- severity / status helpers ---------- */

const severityColor: Record<string, string> = {
  critical: "bg-red-500/20 text-red-400",
  major: "bg-orange-500/20 text-orange-400",
  minor: "bg-yellow-500/20 text-yellow-400",
  info: "bg-blue-500/20 text-blue-400",
};

const statusColor: Record<string, string> = {
  pass: "bg-green-500/20 text-green-400",
  fail: "bg-red-500/20 text-red-400",
  warning: "bg-yellow-500/20 text-yellow-400",
  manual: "bg-purple-500/20 text-purple-400",
};

const itemStatusColor: Record<ItemStatus, string> = {
  pending: "bg-slate-500/20 text-slate-400",
  confirmed: "bg-green-500/20 text-green-400",
  rejected: "bg-red-500/20 text-red-400",
  skipped: "bg-gray-500/20 text-gray-500",
};

const itemStatusLabel: Record<ItemStatus, string> = {
  pending: "待确认",
  confirmed: "已确认",
  rejected: "不通过",
  skipped: "跳过",
};

const nextStatus: Record<ItemStatus, ItemStatus> = {
  pending: "confirmed",
  confirmed: "rejected",
  rejected: "skipped",
  skipped: "pending",
};

/* ---------- main component ---------- */

export default function ChecklistPage() {
  const router = useRouter();
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [itemStatuses, setItemStatuses] = useState<Record<string, ItemStatus>>({});
  const [isValidating, setIsValidating] = useState(false);
  const [hasSelectionData, setHasSelectionData] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // Load from sessionStorage
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem("validationResult");
      if (stored) {
        const parsed = JSON.parse(stored) as ValidationResult;
        setValidationResult(parsed);
        const statuses: Record<string, ItemStatus> = {};
        parsed.finalChecklist?.forEach((item) => {
          statuses[item.id] = "pending";
        });
        setItemStatuses(statuses);
        return;
      }

      // No validation result — check if selection data exists (stored as separate keys by rules page)
      const parsedRules = sessionStorage.getItem("parsedRules");
      const confirmedProducts = sessionStorage.getItem("confirmedProducts");
      if (parsedRules && confirmedProducts) {
        setHasSelectionData(true);
      }
    } catch {
      setParseError("数据解析失败，请重新从规则配置页生成");
    }
  }, []);

  // Auto-trigger validation from selection data
  const handleAutoValidate = useCallback(async () => {
    try {
      const parsedRulesStr = sessionStorage.getItem("parsedRules");
      const confirmedProductsStr = sessionStorage.getItem("confirmedProducts");
      const executionResultStr = sessionStorage.getItem("executionResult");
      const platformStr = sessionStorage.getItem("selectedPlatform");

      if (!parsedRulesStr || !confirmedProductsStr) {
        setParseError("未找到选品结果数据，请先在规则配置页完成选品执行");
        return;
      }

      const parsedRules = JSON.parse(parsedRulesStr);
      const confirmedProducts = JSON.parse(confirmedProductsStr);
      const executionResult = executionResultStr ? JSON.parse(executionResultStr) : {};
      const platform = platformStr || "tmall";

      setIsValidating(true);
      setParseError(null);

      const response = await fetch("/api/agents/selection-validator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parsedRules,
          confirmedProducts,
          executionResult: executionResult || {},
          platform: platform || "tmall",
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error("校验请求失败");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");
        for (const line of lines) {
          if (line.startsWith("data: ") && line !== "data: [DONE]") {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.content) fullText += data.content;
            } catch { /* skip */ }
          }
        }
      }

      // Parse JSON from streamed text
      const jsonMatch = fullText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("无法解析校验结果");

      const result = JSON.parse(jsonMatch[0]) as ValidationResult;
      setValidationResult(result);
      sessionStorage.setItem("validationResult", JSON.stringify(result));

      const statuses: Record<string, ItemStatus> = {};
      result.finalChecklist?.forEach((item: ChecklistEntry) => {
        statuses[item.id] = "pending";
      });
      setItemStatuses(statuses);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "校验生成失败");
    } finally {
      setIsValidating(false);
    }
  }, []);

  // Auto-trigger validation when selection data exists but no validation result
  useEffect(() => {
    if (hasSelectionData && !validationResult && !isValidating && !parseError) {
      handleAutoValidate();
    }
  }, [hasSelectionData, validationResult, isValidating, parseError, handleAutoValidate]);

  const toggleItemStatus = (id: string) => {
    setItemStatuses((prev) => ({
      ...prev,
      [id]: nextStatus[prev[id] || "pending"],
    }));
  };

  // Counts
  const confirmedCount = Object.values(itemStatuses).filter((s) => s === "confirmed").length;
  const rejectedCount = Object.values(itemStatuses).filter((s) => s === "rejected").length;
  const skippedCount = Object.values(itemStatuses).filter((s) => s === "skipped").length;
  const totalCount = Object.keys(itemStatuses).length;
  const progressPercent = totalCount > 0 ? Math.round(((confirmedCount + rejectedCount + skippedCount) / totalCount) * 100) : 0;

  const summary = validationResult?.summary;

  // ---------- Render: No data ----------
  if (!validationResult && !isValidating && !hasSelectionData) {
    return (
      <SidebarLayout>
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] text-center px-4">
          <div className="w-16 h-16 rounded-full bg-[#1a1d27] flex items-center justify-center mb-4">
            <Shield className="w-8 h-8 text-blue-400/50" />
          </div>
          <h3 className="text-lg font-medium text-[#e2e8f0] mb-2">暂无校验数据</h3>
          <p className="text-[#94a3b8] mb-4 text-sm">请先在规则配置页完成选品，系统将自动生成校验清单</p>
          <Button variant="outline" className="border-[#2a2d3a] text-[#94a3b8]" onClick={() => router.push("/rules")}>
            前往规则配置
            <ArrowRight className="w-4 h-4 ml-1" />
          </Button>
        </div>
      </SidebarLayout>
    );
  }

  // ---------- Render: Has selection data, no validation (auto-triggered, show loading) ----------
  if (!validationResult && !isValidating && hasSelectionData) {
    return (
      <SidebarLayout>
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] text-center px-4">
          <div className="w-16 h-16 rounded-full bg-blue-500/10 flex items-center justify-center mb-4">
            <Shield className="w-8 h-8 text-blue-400" />
          </div>
          <h3 className="text-lg font-medium text-[#e2e8f0] mb-2">检测到选品结果</h3>
          <p className="text-[#94a3b8] mb-4 text-sm">基于选品结果自动生成校验清单，逐项确认后方可上线</p>
          {parseError && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-2 rounded-lg mb-4 text-sm">{parseError}</div>
          )}
          <Button onClick={handleAutoValidate} className="bg-blue-600 hover:bg-blue-700 text-white">
            <Shield className="w-4 h-4 mr-2" />
            重新生成校验清单
          </Button>
        </div>
      </SidebarLayout>
    );
  }

  // ---------- Render: Validating ----------
  if (isValidating) {
    return (
      <SidebarLayout>
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] text-center px-4">
          <Loader2 className="w-10 h-10 text-blue-400 animate-spin mb-4" />
          <h3 className="text-lg font-medium text-[#e2e8f0] mb-2">正在生成校验清单...</h3>
          <p className="text-[#94a3b8] text-sm">基于选品结果逐项校验中，请稍候</p>
        </div>
      </SidebarLayout>
    );
  }

  // ---------- Render: Results ----------
  return (
    <SidebarLayout>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-[#e2e8f0]">检查与确认</h1>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="border-[#2a2d3a] text-[#94a3b8]" onClick={() => router.push("/rules")}>
              返回规则配置
            </Button>
            <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={handleAutoValidate}>
              重新校验
            </Button>
          </div>
        </div>

        {/* Overall verdict banner */}
        {summary && (
          <div className={`rounded-lg border px-4 py-3 flex items-center gap-3 ${
            summary.overallStatus === "pass"
              ? "bg-green-500/10 border-green-500/30"
              : summary.overallStatus === "conditional_pass"
              ? "bg-yellow-500/10 border-yellow-500/30"
              : "bg-red-500/10 border-red-500/30"
          }`}>
            {summary.overallStatus === "pass" ? (
              <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0" />
            ) : summary.overallStatus === "conditional_pass" ? (
              <AlertTriangle className="w-5 h-5 text-yellow-400 shrink-0" />
            ) : (
              <AlertOctagon className="w-5 h-5 text-red-400 shrink-0" />
            )}
            <div>
              <div className={`font-medium text-sm ${
                summary.overallStatus === "pass" ? "text-green-400" : summary.overallStatus === "conditional_pass" ? "text-yellow-400" : "text-red-400"
              }`}>
                {summary.overallStatus === "pass" ? "校验通过" : summary.overallStatus === "conditional_pass" ? "有条件通过" : "存在阻断项"}
              </div>
              {summary.overallVerdict && <div className="text-xs text-[#94a3b8] mt-0.5">{summary.overallVerdict}</div>}
            </div>
          </div>
        )}

        {/* Summary cards */}
        {summary && (
          <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">校验进度</div>
                <div className="text-lg font-semibold text-[#e2e8f0]">{progressPercent}%</div>
                <div className="w-full bg-[#2a2d3a] rounded-full h-1.5 mt-1.5">
                  <div className="bg-blue-500 h-1.5 rounded-full transition-all" style={{ width: `${progressPercent}%` }} />
                </div>
              </CardContent>
            </Card>
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">通过</div>
                <div className="text-lg font-semibold text-green-400">{summary.passCount}</div>
              </CardContent>
            </Card>
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">不通过</div>
                <div className="text-lg font-semibold text-red-400">{summary.failCount}</div>
              </CardContent>
            </Card>
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">警告</div>
                <div className="text-lg font-semibold text-yellow-400">{summary.warningCount}</div>
              </CardContent>
            </Card>
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">阻断</div>
                <div className="text-lg font-semibold text-red-500">{summary.blockerCount}</div>
              </CardContent>
            </Card>
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-3 text-center">
                <div className="text-xs text-[#94a3b8] mb-1">待确认</div>
                <div className="text-lg font-semibold text-purple-400">{summary.manualCount}</div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Tabs */}
        <Tabs defaultValue="checklist">
          <TabsList className="bg-[#1a1d27] border-[#2a2d3a]">
            <TabsTrigger value="checklist">校验清单</TabsTrigger>
            <TabsTrigger value="blockers">阻断项</TabsTrigger>
          </TabsList>

          {/* Checklist tab */}
          <TabsContent value="checklist">
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[#2a2d3a] bg-[#141620]">
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium w-20">状态</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium w-20">严重度</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">类别</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">校验项</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">判定依据</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">计算公式</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">结果</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">原文引用</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">影响商品</th>
                        <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">建议</th>
                        <th className="text-center px-3 py-2.5 text-[#94a3b8] font-medium w-24">确认</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validationResult?.finalChecklist?.map((item) => (
                        <tr key={item.id} className="border-b border-[#2a2d3a]/50 hover:bg-[#1e2130]">
                          <td className="px-3 py-2">
                            <Badge className={`${statusColor[item.status] || "bg-gray-500/20 text-gray-400"} text-xs`}>
                              {item.status === "pass" ? "通过" : item.status === "fail" ? "不通过" : item.status === "warning" ? "警告" : "待确认"}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">
                            <Badge className={`${severityColor[item.severity] || ""} text-xs`}>{item.severity}</Badge>
                          </td>
                          <td className="px-3 py-2 text-[#94a3b8]">{item.category}</td>
                          <td className="px-3 py-2 text-[#e2e8f0]">{item.item}</td>
                          <td className="px-3 py-2 text-[#94a3b8] text-xs max-w-[160px]">
                            {item.basis ? (
                              <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left">{item.basis}</TooltipTrigger><TooltipContent className="max-w-sm">{item.basis}</TooltipContent></Tooltip></TooltipProvider>
                            ) : "—"}
                          </td>
                          <td className="px-3 py-2 text-[#94a3b8] text-xs max-w-[120px] font-mono">
                            {item.calculationFormula ? (
                              <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left">{item.calculationFormula}</TooltipTrigger><TooltipContent className="max-w-sm font-mono">{item.calculationFormula}</TooltipContent></Tooltip></TooltipProvider>
                            ) : "—"}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            <span className={item.checkResult === "通过" ? "text-green-400" : item.checkResult === "不通过" ? "text-red-400" : "text-yellow-400"}>
                              {item.checkResult || "—"}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <SourceRefBadge sourceRef={item.sourceRef} sourceQuote={item.sourceQuote} />
                          </td>
                          <td className="px-3 py-2 text-xs text-[#94a3b8]">
                            {item.affectedProducts?.length ? item.affectedProducts.join(", ") : "—"}
                          </td>
                          <td className="px-3 py-2 text-xs text-[#94a3b8] max-w-[120px]">
                            {item.suggestion ? (
                              <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left">{item.suggestion}</TooltipTrigger><TooltipContent className="max-w-sm">{item.suggestion}</TooltipContent></Tooltip></TooltipProvider>
                            ) : "—"}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <button
                              onClick={() => toggleItemStatus(item.id)}
                              className={`px-2 py-0.5 rounded text-xs cursor-pointer transition-colors ${itemStatusColor[itemStatuses[item.id] || "pending"]}`}
                            >
                              {itemStatusLabel[itemStatuses[item.id] || "pending"]}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Blockers tab */}
          <TabsContent value="blockers">
            {(!validationResult?.blockers || validationResult.blockers.length === 0) ? (
              <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                <CardContent className="flex flex-col items-center justify-center py-10">
                  <CheckCircle2 className="w-10 h-10 text-green-400/50 mb-2" />
                  <p className="text-[#94a3b8]">无阻断项</p>
                </CardContent>
              </Card>
            ) : (
              <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-[#2a2d3a] bg-[#141620]">
                          <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium w-10">#</th>
                          <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">阻断项</th>
                          <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">原因</th>
                          <th className="text-left px-3 py-2.5 text-[#94a3b8] font-medium">修复建议</th>
                          <th className="text-center px-3 py-2.5 text-[#94a3b8] font-medium w-20">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validationResult.blockers.map((b, i) => (
                          <tr key={b.id || i} className="border-b border-[#2a2d3a]/50 hover:bg-[#1e2130]">
                            <td className="px-3 py-2 text-red-400 font-mono">{i + 1}</td>
                            <td className="px-3 py-2 text-[#e2e8f0]">{b.item}</td>
                            <td className="px-3 py-2 text-[#94a3b8] text-xs">{b.reason}</td>
                            <td className="px-3 py-2 text-xs">
                              <span className="text-blue-400">{b.suggestion}</span>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <Link href="/rules">
                                <Button variant="ghost" size="sm" className="text-blue-400 hover:text-blue-300 h-7 text-xs">
                                  去修复 <ExternalLink className="w-3 h-3 ml-1" />
                                </Button>
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>

        {/* Bottom action bar */}
        <div className="flex items-center justify-between bg-[#1a1d27] border border-[#2a2d3a] rounded-lg px-4 py-3">
          <div className="text-sm text-[#94a3b8]">
            已确认 <span className="text-green-400 font-medium">{confirmedCount}</span> / 不通过 <span className="text-red-400 font-medium">{rejectedCount}</span> / 跳过 <span className="text-gray-500 font-medium">{skippedCount}</span> / 共 {totalCount} 项
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="border-[#2a2d3a] text-[#94a3b8]" onClick={() => router.push("/rules")}>
              返回修改
            </Button>
            <Button
              size="sm"
              className={`${rejectedCount === 0 && confirmedCount > 0 ? "bg-green-600 hover:bg-green-700" : "bg-blue-600 hover:bg-blue-700"}`}
              disabled={confirmedCount === 0}
            >
              {rejectedCount === 0 && confirmedCount > 0 ? "确认通过" : "确认完成"}
            </Button>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
}
