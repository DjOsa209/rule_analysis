"use client";

import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { SidebarLayout } from "@/components/sidebar-layout";
import { ruleTemplates } from "@/lib/templates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Search, Clock, Trash2, ChevronRight, History } from "lucide-react";

type ActiveTab = "rules" | "compliance" | "suggestions";
type SOPType = "sales_volume" | "revenue";

const categoryIcons: Record<string, string> = {
  "商品准入条件": "📋", "价格策略": "💰", "库存要求": "📦", "类目限制": "🏷️", "排他规则": "🚫", "其他规则": "📝",
};

const priorityColors: Record<string, string> = {
  high: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  medium: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  low: "bg-slate-500/20 text-slate-400 border-slate-500/30",
};
const priorityLabels: Record<string, string> = { high: "高优先", medium: "中优先", low: "低优先" };

const platformLabels: Record<string, string> = { tmall: "天猫", jd: "京东", pdd: "拼多多", meituan: "美团", "天猫": "天猫", "京东": "京东", "拼多多": "拼多多", "美团": "美团" };

async function streamSSE(
  url: string, body: Record<string, unknown>,
  onChunk: (text: string) => void, onDone: () => void, onError: (err: string) => void
) {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) { const d = await res.json().catch(() => ({ error: "请求失败" })); onError(d.error || "请求失败"); return; }
    const reader = res.body?.getReader();
    if (!reader) { onError("无法读取响应流"); return; }
    const decoder = new TextDecoder(); let buffer = "";
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n"); buffer = lines.pop() || "";
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const data = line.slice(6);
          if (data === "[DONE]") { onDone(); return; }
          try { const p = JSON.parse(data); if (p.error) { onError(p.error); return; } if (p.content) onChunk(p.content); } catch { /* skip */ }
        }
      }
    }
    onDone();
  } catch (err) { onError(err instanceof Error ? err.message : "网络错误"); }
}

function extractJSON(text: string): string {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return m ? m[1].trim() : text.trim();
}

/** 结构化原文引用信息 */
interface SourceRef {
  quote: string;
  sourceType?: "text" | "document" | "image" | "url";
  sourceId?: string;
  pageNumber?: number;
  paragraphIndex?: number;
  charRange?: [number, number];
  sectionTitle?: string;
}

/** 渲染结构化原文引用：优先 sourceRef，兜底 sourceQuote */
function SourceRefBadge({ sourceRef, sourceQuote }: { sourceRef?: SourceRef; sourceQuote?: string }) {
  const ref = sourceRef;
  const quote = ref?.quote || sourceQuote;
  if (!quote && !ref) return <span className="text-[#555]">-</span>;

  // 构建定位标签
  const tags: string[] = [];
  if (ref?.sourceType) tags.push(ref.sourceType === "document" ? "文档" : ref.sourceType === "image" ? "图片" : ref.sourceType === "url" ? "链接" : "文本");
  if (ref?.pageNumber) tags.push(`P${ref.pageNumber}`);
  if (ref?.paragraphIndex) tags.push(`¶${ref.paragraphIndex}`);
  if (ref?.charRange) tags.push(`[${ref.charRange[0]}-${ref.charRange[1]}]`);
  if (ref?.sectionTitle) tags.push(ref.sectionTitle);

  return (
    <div className="flex flex-col gap-0.5 max-w-[220px]">
      <p className="text-xs text-blue-300/80 italic leading-snug truncate" title={quote}>{quote}</p>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((t, i) => (
            <span key={i} className="text-[10px] bg-blue-500/10 text-blue-400/70 px-1 py-0 rounded">{t}</span>
          ))}
        </div>
      )}
      {ref?.sourceId && <p className="text-[10px] text-slate-500 truncate" title={ref.sourceId}>来源: {ref.sourceId}</p>}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ParsedRules = Record<string, any>;

interface RiskPoint {
  level: string; type: string; title?: string; description: string; sourceRule?: string; impact?: string; suggestion?: string; sourceQuote?: string;
  sourceRef?: SourceRef;
  basis?: string; calculationFormula?: string;
  sensitiveWords?: string[]; detectedIn?: string[]; lossAmount?: number; lossThreshold?: number; regulation?: string;
}
interface HumanConfirmItem {
  id: string; title?: string; field?: string; reason?: string; description?: string; options: string[]; defaultAnswer?: string; priority: string;
  basis?: string; calculationFormula?: string; sourceQuote?: string; sourceRef?: SourceRef;
}
interface ChecklistItem {
  id: string; item: string; category: string; status: string; description?: string;
  basis?: string; calculationFormula?: string; sourceQuote?: string; sourceRef?: SourceRef; autoCheckable?: boolean; notes?: string;
}
interface ProductSuggestion {
  category: string; priority: string; reason: string; skuLimit: number | null;
  keyMetrics: { metric: string; requirement: string; tip: string }[];
  recommendedTags: string[]; riskPoints: string[];
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SuggestResult = Record<string, any>;

export default function RulesPage() {
  const router = useRouter();
  const [rulesText, setRulesText] = useState("");
  const [inputMode, setInputMode] = useState<"text" | "url" | "image">("text");
  const [documentUrl, setDocumentUrl] = useState("");
  const [documentType, setDocumentType] = useState<"web" | "feishu" | "wecom" | "other">("web");
  const [customCookies, setCustomCookies] = useState("");
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [imageDataList, setImageDataList] = useState<string[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<string>("");
  const [activeTab, setActiveTab] = useState<ActiveTab>("rules");

  const [parsedRules, setParsedRules] = useState<ParsedRules | null>(null);
  const [riskPoints, setRiskPoints] = useState<RiskPoint[]>([]);
  const [humanConfirms, setHumanConfirms] = useState<HumanConfirmItem[]>([]);
  const [suggestResult, setSuggestResult] = useState<SuggestResult | null>(null);

  const [isParsing, setIsParsing] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [isComplianceChecking, setIsComplianceChecking] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Selection session history
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Array<{
    id: string; name: string; platform: string; sop_type: string;
    status: string; product_count: number; created_at: string; updated_at: string | null;
  }>>([]);
  const [sessionSearch, setSessionSearch] = useState("");
  const [isLoadingSession, setIsLoadingSession] = useState(false);

  // Compliance check result
  const [complianceResult, setComplianceResult] = useState<{
    checklist: ChecklistItem[];
    riskPoints: RiskPoint[];
    humanConfirmItems: HumanConfirmItem[];
    summary: { totalChecks: number; highRisks: number; mediumRisks: number; lowRisks: number; pendingConfirms: number; complianceScore: number };
  } | null>(null);


  // SOP mode
  const [sopType, setSopType] = useState<SOPType>("sales_volume");

  // Tier table inputs for recalculation
  const [tierInputs, setTierInputs] = useState<Record<string, number | undefined>>({});
  const [supplementInfo, setSupplementInfo] = useState<Record<string, string>>({});
  const [supplementText, setSupplementText] = useState("");
  const [isParsingSupplement, setIsParsingSupplement] = useState(false);

  // Product selection confirmation
  const [confirmedProductIds, setConfirmedProductIds] = useState<string[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<{
    confirmedProducts: {
      productId: string; name: string;
      confirmedMetrics: { availableStock: number; unitProfit: number; margin: number; estimatedRevenue: number; estimatedProfit: number; estimatedSubsidy: number; estimatedIncentive: number };
      channelAssignments: { channel: string; storeId: string }[];
      riskNotes: string[];
    }[];
    profitSummary: { totalEstimatedProfit: number; totalTrafficExposure?: number; totalEstimatedSales?: number; totalSubsidyIncome: number; totalIncentiveIncome: number; avgMargin: number; avgConversionRate?: number; riskLevel: string };
    warnings: string[];
  } | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    finalChecklist: Array<{
      id: string; category: string; item: string; status: string; severity: string;
      basis: string; calculationFormula: string; checkResult: string;
      sourceRef?: { quote: string; sourceType?: string; sectionTitle?: string };
      affectedProducts: string[]; suggestion: string;
    }>;
    blockers: Array<{ item: string; severity: string; affectedProducts: string[]; suggestion: string }>;
    summary: { totalChecks: number; passCount: number; failCount: number; warningCount: number; manualCount: number; blockerCount: number; overallStatus: string; overallVerdict: string };
  } | null>(null);

  // Internal rules
  const [internalRules, setInternalRules] = useState({
    expectationType: "sales" as "sales" | "revenue",
    expectationTarget: "",
    sortingPrimary: "historical_sales" as string,
    sortingSecondary: "margin" as string,
    aovTarget: "",
    notes: "",
  });

  // --- Selection Session Management ---
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await fetch("/api/selection-sessions");
      if (res.ok) { const data = await res.json(); setSessions(data.sessions || []); }
    } catch { /* ignore */ }
    setSessionsLoading(false);
  }, []);

  const saveSession = useCallback(async (updates: Record<string, unknown>) => {
    if (!currentSessionId) return;
    try {
      await fetch(`/api/selection-sessions/${currentSessionId}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      loadSessions();
    } catch { /* ignore */ }
  }, [currentSessionId, loadSessions]);

  const loadSession = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/selection-sessions/${sessionId}`);
      if (res.ok) {
        const data = await res.json();
        const s = data.session;
        if (!s) return;
        setCurrentSessionId(s.id);
        if (s.parsed_rules) { setParsedRules(s.parsed_rules); }
        if (s.supplement_info) setSupplementInfo(s.supplement_info);
        if (s.rules_text) setRulesText(s.rules_text);
        if (s.platform) setSelectedPlatform(s.platform);
        if (s.candidate_products || s.tier_tables || s.profit_summary || s.sop_plan) {
          setSuggestResult({
            candidateProducts: s.candidate_products || [],
            tierTables: s.tier_tables || [],
            profitSummary: s.profit_summary || { totalEstimatedProfit: 0, totalTrafficExposure: 0, totalEstimatedSales: 0, avgConversionRate: 0, totalSubsidyIncome: 0, totalIncentiveIncome: 0, avgMargin: 0, riskLevel: "low" },
            sopPlan: s.sop_plan || null,
          } as any);
        }
        if (s.confirmed_products) setConfirmedProductIds((s.confirmed_products as Array<{productId: string}>).map((p: {productId: string}) => p.productId));
        if (s.execution_result) setExecutionResult(s.execution_result as any);
        if (s.validation_result) setValidationResult(s.validation_result as any);
      }
    } catch { /* ignore */ }
  }, []);

  const createSession = useCallback(async (data: Record<string, unknown>): Promise<string | null> => {
    try {
      const res = await fetch("/api/selection-sessions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const result = await res.json();
        const sid = result.session?.id;
        if (sid) { setCurrentSessionId(sid); loadSessions(); }
        return sid;
      }
    } catch { /* ignore */ }
    return null;
  }, [loadSessions]);

  const loadSessionById = useCallback(async (id: string) => {
    setIsLoadingSession(true);
    try {
      const res = await fetch(`/api/selection-sessions/${id}`);
      if (res.ok) {
        const data = await res.json();
        const s = data.session;
        if (!s) return;
        setCurrentSessionId(s.id);
        if (s.parsed_rules) { setParsedRules(s.parsed_rules); setActiveTab("suggestions"); }
        if (s.candidate_products) setSuggestResult(prev => ({ ...prev, candidateProducts: s.candidate_products }));
        if (s.tier_tables) setSuggestResult(prev => ({ ...prev, tierTables: s.tier_tables }));
        if (s.profit_summary) setSuggestResult(prev => ({ ...prev, profitSummary: s.profit_summary }));
        if (s.sop_plan) setSuggestResult(prev => ({ ...prev, sopPlan: s.sop_plan }));
        if (s.supplement_info) setSupplementInfo(s.supplement_info);
        if (s.confirmed_products) setConfirmedProductIds(s.confirmed_products.map((p: { productId: string }) => p.productId));
        if (s.execution_result) setExecutionResult(s.execution_result);
        if (s.validation_result) setValidationResult(s.validation_result);
        if (s.platform) setSelectedPlatform(s.platform);
        if (s.sop_type) setSopType(s.sop_type);
        if (s.rules_text) setRulesText(s.rules_text);
        setError(null);
      }
    } catch { /* ignore */ }
    finally { setIsLoadingSession(false); }
  }, []);

  const deleteSessionById = useCallback(async (id: string) => {
    try {
      await fetch(`/api/selection-sessions/${id}`, { method: "DELETE" });
      if (currentSessionId === id) setCurrentSessionId(null);
      loadSessions();
    } catch { /* ignore */ }
  }, [currentSessionId, loadSessions]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  const handleTemplateSelect = useCallback((templateId: string) => {
    const tpl = ruleTemplates.find((t) => t.id === templateId);
    if (tpl) { setSelectedTemplate(templateId); setRulesText(tpl.rules); setError(null); }
  }, []);

  const handleAddImageUrl = useCallback(() => {
    if (imageUrlInput.trim() && !imageUrls.includes(imageUrlInput.trim())) {
      setImageUrls(prev => [...prev, imageUrlInput.trim()]);
      setImageUrlInput("");
    }
  }, [imageUrlInput, imageUrls]);

  const handleRemoveImageUrl = useCallback((url: string) => {
    setImageUrls(prev => prev.filter(u => u !== url));
  }, []);

  const handleImageFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          const dataUrl = ev.target!.result as string;
          setImagePreviews(prev => [...prev, dataUrl]);
          setImageDataList(prev => [...prev, dataUrl]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  }, []);

  const handleRemoveImageFile = useCallback((index: number) => {
    setImagePreviews(prev => prev.filter((_, i) => i !== index));
    setImageDataList(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleFetchUrl = useCallback(async () => {
    if (!documentUrl.trim()) return;
    setIsFetchingUrl(true);
    try {
      const res = await fetch("/api/agents/rule-parser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentUrl, documentType, customCookies, platform: selectedPlatform || undefined }),
      });
      const reader = res.body?.getReader();
      if (!reader) return;
      let fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = new TextDecoder().decode(value);
        for (const line of chunk.split("\n")) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.content) fullText += data.content;
            } catch { /* skip */ }
          }
        }
      }
      try {
        const parsed = JSON.parse(fullText);
        if (parsed.categories) {
          const rulesFromDoc = parsed.categories
            .map((cat: { name: string; rules: { description: string }[] }) =>
              cat.rules.map((r: { description: string }) => r.description).join("\n")
            )
            .join("\n");
          setRulesText(rulesFromDoc);
        }
      } catch { /* ignore */ }
    } catch (e) {
      console.error("Failed to fetch URL:", e);
    } finally {
      setIsFetchingUrl(false);
    }
  }, [documentUrl, documentType, customCookies, selectedPlatform]);

  const handleParse = useCallback(async () => {
    const hasText = rulesText.trim();
    const hasUrl = documentUrl.trim();
    const hasImages = imageUrls.length > 0 || imageDataList.length > 0;
    if (!hasText && !hasUrl && !hasImages) { setError("请先输入规则文本、文档链接或上传图片"); return; }
    setIsParsing(true); setError(null); setParsedRules(null); setSuggestResult(null); setRiskPoints([]); setHumanConfirms([]); setComplianceResult(null); setStreamingText(""); setActiveTab("rules");
    
    // Build request body
    const body: Record<string, unknown> = { platform: selectedPlatform, storeId: null };
    if (hasText) body.rules = rulesText;
    if (hasUrl) { body.documentUrl = documentUrl; body.documentType = documentType; if (customCookies) body.customCookies = customCookies; }
    if (imageUrls.length > 0) body.imageUrls = imageUrls;
    if (imageDataList.length > 0) body.imageData = imageDataList;
    
    let acc = "";
    // Agent 1: 规则解析器 — 只做结构化解析
    await streamSSE("/api/agents/rule-parser", body,
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => {
        try {
          const json = JSON.parse(extractJSON(acc));
          setParsedRules(json);
          // 自动创建/更新选品会话
          (async () => {
            try {
              const payload: Record<string, unknown> = { platform: selectedPlatform || "tmall", sopType: sopType, parsedRules: json, rulesText: rulesText, status: "parsed" };
              if (currentSessionId) { payload.sessionId = currentSessionId; }
              const res = await fetch("/api/selection-sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
              const data = await res.json();
              if (data.session?.id) { setCurrentSessionId(data.session.id); }
              loadSessions();
            } catch { /* 静默失败 */ }
          })();
        } catch { setError("规则解析结果格式异常，请重试"); }
        setStreamingText(""); setIsParsing(false);
      },
      (err) => { setError(err); setIsParsing(false); setStreamingText(""); }
    );
  }, [rulesText, selectedPlatform, documentUrl, imageUrls, imageDataList]);

  const handleComplianceCheck = useCallback(async () => {
    if (!parsedRules) { setError("请先解析活动规则"); return; }
    setIsComplianceChecking(true); setError(null); setComplianceResult(null); setStreamingText(""); setActiveTab("compliance");
    let acc = "";
    // Agent 2: 合规检测器 — 生成检查清单/风险/人工确认
    await streamSSE("/api/agents/compliance-checker", { parsedRules, platform: selectedPlatform },
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => {
        try {
          const json = JSON.parse(extractJSON(acc));
          setComplianceResult(json);
          if (json.riskPoints) setRiskPoints(json.riskPoints);
          if (json.humanConfirmItems) setHumanConfirms(json.humanConfirmItems);
        } catch { setError("合规检测结果格式异常，请重试"); }
        setStreamingText(""); setIsComplianceChecking(false);
      },
      (err) => { setError(err); setIsComplianceChecking(false); setStreamingText(""); }
    );
  }, [parsedRules, selectedPlatform]);

  const handleSuggest = useCallback(async () => {
    if (!parsedRules) { setError("请先解析活动规则"); return; }
    setIsSuggesting(true); setError(null); setSuggestResult(null); setStreamingText(""); setActiveTab("suggestions");
    setConfirmedProductIds([]); setExecutionResult(null);
    let acc = "";
    // Agent 3: 选品决策器
    await streamSSE("/api/agents/product-selector", { parsedRules, sopType, internalRules, productContext: JSON.stringify(internalRules) },
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => { try { const r = JSON.parse(extractJSON(acc)); setSuggestResult(r); /* 自动更新会话 */ if (currentSessionId) { fetch(`/api/selection-sessions/${currentSessionId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateProducts: r.candidateProducts, tierTables: r.tierTables, profitSummary: r.profitSummary, sopPlan: r.sopPlan, status: "planned", productCount: r.candidateProducts?.length || 0 }) }).catch(() => {}); loadSessions(); } } catch { setError("选品建议格式异常"); } setStreamingText(""); setIsSuggesting(false); },
      (err) => { setError(err); setIsSuggesting(false); setStreamingText(""); }
    );
  }, [parsedRules, sopType, internalRules]);

  const handleParseSupplement = useCallback(async () => {
    if (!supplementText.trim() || !parsedRules) return;
    setIsParsingSupplement(true);
    try {
      const response = await fetch("/api/parse-supplement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplementText,
          categories: parsedRules.categories || [],
          humanConfirms: (parsedRules as Record<string, unknown>).humanConfirms || [],
        }),
      });
      if (!response.ok || !response.body) throw new Error("解析失败");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = "";
      let parsed: { fillMap?: Record<string, string>; analysis?: string } | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        for (const line of text.split("\n")) {
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
          try {
            const data = JSON.parse(line.slice(6)) as { content?: string; parsed?: { fillMap?: Record<string, string>; analysis?: string } };
            if (data.content) fullContent += data.content;
            if (data.parsed) parsed = data.parsed;
          } catch { /* skip */ }
        }
      }
      if (parsed?.fillMap) {
        const newInfo = { ...supplementInfo };
        Object.entries(parsed.fillMap).forEach(([key, val]) => {
          if (typeof val === "string") newInfo[key] = val;
        });
        setSupplementInfo(newInfo);
      }
      // If no structured parse, try extracting from raw content
      if (!parsed?.fillMap && fullContent) {
        try {
          const cleaned = fullContent.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
          const raw = JSON.parse(cleaned) as { fillMap?: Record<string, string>; analysis?: string };
          if (raw.fillMap) {
            const newInfo = { ...supplementInfo };
            Object.entries(raw.fillMap).forEach(([key, val]) => {
              if (typeof val === "string") newInfo[key] = val;
            });
            setSupplementInfo(newInfo);
          }
        } catch { /* fallback */ }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "补充信息解析失败");
    } finally {
      setIsParsingSupplement(false);
      // 补充信息解析完成后自动生成选品建议
      if (parsedRules) {
        handleSuggest();
      }
    }
  }, [supplementText, parsedRules, supplementInfo, handleSuggest]);

  const handleRecalculate = useCallback(async () => {
    if (!suggestResult || !parsedRules) return;
    setIsSuggesting(true); setError(null); setStreamingText(""); setActiveTab("suggestions");

    // Build userInput from tierInputs and existing tier table structure
    const userInput = { sopType, tierInputs, originalSuggestion: suggestResult, parsedRules };

    let acc = "";
    await streamSSE("/api/agents/product-selector", { recalculate: true, userInput, sopType, parsedRules },
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => {
        try {
          const newResult = JSON.parse(extractJSON(acc));
          setSuggestResult(newResult);
          setTierInputs({});
        } catch { setError("重新计算结果格式异常"); }
        setStreamingText(""); setIsSuggesting(false);
      },
      (err) => { setError(err); setIsSuggesting(false); setStreamingText(""); }
    );
  }, [suggestResult, parsedRules, sopType, tierInputs]);

  const toggleProductConfirm = useCallback((productId: string) => {
    setConfirmedProductIds(prev =>
      prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]
    );
  }, []);

  const handleConfirmAndExecute = useCallback(async () => {
    if (!parsedRules || !suggestResult || confirmedProductIds.length === 0) {
      setError("请至少勾选一个候选商品"); return;
    }
    setIsExecuting(true); setError(null); setStreamingText("");
    const confirmedCandidates = (suggestResult.candidateProducts || [])
      .filter((p: { productId: string }) => confirmedProductIds.includes(p.productId));
    let acc = "";
    await streamSSE("/api/agents/product-selector", {
      mode: "execute", parsedRules, sopType, confirmedProducts: confirmedCandidates,
      tierTables: suggestResult.tierTables,
    },
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => {
        try {
          const result = JSON.parse(extractJSON(acc));
          setExecutionResult(result);
          // Store selection data for checklist page to auto-generate
          sessionStorage.setItem("parsedRules", JSON.stringify(parsedRules));
          sessionStorage.setItem("confirmedProducts", JSON.stringify(confirmedCandidates));
          sessionStorage.setItem("executionResult", JSON.stringify(result));
          sessionStorage.setItem("selectedPlatform", selectedPlatform || "");
          // Clear stale validation result so checklist page will re-validate
          sessionStorage.removeItem("validationResult");
          sessionStorage.removeItem("validatedPlatform");
          // Update session in DB
          saveSession({ executionResult: result, confirmedProducts: confirmedCandidates, status: "executed" });
        } catch { setError("选品执行结果格式异常"); }
        setStreamingText(""); setIsExecuting(false);
      },
      (err) => { setError(err); setIsExecuting(false); setStreamingText(""); }
    );
  }, [parsedRules, suggestResult, sopType, confirmedProductIds]);

  const handleValidate = useCallback(async () => {
    if (!parsedRules || !executionResult || confirmedProductIds.length === 0) {
      setError("请先完成选品确认和执行"); return;
    }
    setIsValidating(true); setError(null); setStreamingText("");
    const confirmedCandidates = (suggestResult?.candidateProducts || [])
      .filter((p: { productId: string }) => confirmedProductIds.includes(p.productId));
    let acc = "";
    await streamSSE("/api/agents/selection-validator", {
      parsedRules, confirmedProducts: confirmedCandidates,
      executionResult, platform: selectedPlatform,
    },
      (chunk) => { acc += chunk; setStreamingText(acc); },
      () => {
        try {
          const result = JSON.parse(extractJSON(acc));
          setValidationResult(result);
          // Store result in sessionStorage for checklist page to pick up
          sessionStorage.setItem("validationResult", JSON.stringify(result));
          sessionStorage.setItem("validatedPlatform", selectedPlatform || "");
          // Update session in DB
          saveSession({ validationResult: result, status: "validated" });
        } catch { setError("校验结果格式异常"); }
        setStreamingText(""); setIsValidating(false);
      },
      (err) => { setError(err); setIsValidating(false); setStreamingText(""); }
    );
  }, [parsedRules, executionResult, confirmedProductIds, suggestResult, selectedPlatform]);

  const handleGoToChecklist = useCallback(() => {
    router.push("/checklist");
  }, [router]);

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => { const text = ev.target?.result; if (typeof text === "string") { setRulesText(text); setSelectedTemplate(null); setError(null); } };
    reader.readAsText(file);
  }, []);

  const riskLevelColors: Record<string, string> = { high: "border-red-500/30 bg-red-500/5", medium: "border-amber-500/30 bg-amber-500/5", low: "border-blue-500/30 bg-blue-500/5" };
  const riskLevelAccents: Record<string, string> = { high: "text-red-400", medium: "text-amber-400", low: "text-blue-400" };
  const riskLevelLabels: Record<string, string> = { high: "高风险", medium: "中风险", low: "低风险" };
  const confirmPriorityColors: Record<string, string> = { high: "bg-red-500/20 text-red-400", medium: "bg-amber-500/20 text-amber-400", low: "bg-slate-500/20 text-slate-400" };
  const riskTypeLabels: Record<string, string> = {
    sensitive_word: "敏感词", loss_warning: "亏损预警", legal: "法律法规",
    compliance: "合规风险", operational: "运营风险", financial: "财务风险", competitive: "竞争风险",
  };

  const pr = parsedRules?.platformRules;

  return (
    <SidebarLayout>
      <div className="p-6 h-full">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-slate-100">规则配置</h1>
          <p className="text-sm text-slate-500 mt-1">上传/输入活动规则，AI 智能解析并生成选品建议</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-6 gap-4 overflow-hidden">
          {/* History Panel */}
          <div className="lg:col-span-1 flex flex-col gap-3 overflow-y-auto max-h-[calc(100vh-140px)] pr-1">
            <div className="text-sm font-medium text-slate-300 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" /> 选品历史
            </div>
            <Input placeholder="搜索..." value={sessionSearch} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSessionSearch(e.target.value)} className="bg-[#0f1117] border-[#2a2d3a] text-xs h-7" />
            <div className="flex flex-col gap-1.5">
              {sessionsLoading ? (
                <div className="text-xs text-slate-500 text-center py-4">加载中...</div>
              ) : sessions.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-4">暂无历史记录</div>
              ) : (
                sessions.map((s) => (
                  <button key={s.id} onClick={() => loadSession(s.id)}
                    className={`text-left p-2 rounded border text-xs transition-colors ${currentSessionId === s.id ? "bg-blue-500/10 border-blue-500/30 text-blue-300" : "bg-[#1a1d27] border-[#2a2d3a] text-slate-400 hover:border-slate-500"}`}>
                    <div className="font-medium truncate">{s.name || `${s.platform} ${s.sop_type === "revenue" ? "拉收入" : "拉销量"}`}</div>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500">
                      <span>{s.platform}</span>
                      <span className={`px-1 rounded ${s.status === "planned" ? "bg-amber-500/10 text-amber-400" : s.status === "executed" ? "bg-green-500/10 text-green-400" : s.status === "validated" ? "bg-blue-500/10 text-blue-400" : "bg-slate-500/10 text-slate-400"}`}>{s.status === "planned" ? "已规划" : s.status === "executed" ? "已执行" : s.status === "validated" ? "已校验" : s.status}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">{s.product_count}个商品 · {new Date(s.created_at).toLocaleDateString()}</div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Left Panel - Input */}
          <div className="lg:col-span-2 flex flex-col gap-4 overflow-y-auto max-h-[calc(100vh-140px)] pr-1">
            {/* Template Selection */}
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium text-slate-300">选择规则模板</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="grid grid-cols-2 gap-2">
                  {ruleTemplates.map((tpl) => (
                    <button key={tpl.id} onClick={() => handleTemplateSelect(tpl.id)}
                      className={`text-left p-3 rounded-lg border transition-all ${selectedTemplate === tpl.id ? "border-blue-500/50 bg-blue-500/10" : "border-[#2a2d3a] bg-[#0f1117] hover:border-[#3a3d4a]"}`}>
                      <div className="flex items-center gap-2 mb-1"><span className="text-base">{tpl.icon}</span><span className="text-sm font-medium text-slate-200">{tpl.name}</span></div>
                      <p className="text-xs text-slate-500">{tpl.description}</p>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Rule Input */}
            <Card className="bg-[#1a1d27] border-[#2a2d3a] flex-1 flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-medium text-slate-300">活动规则内容</CardTitle>
                  <Select value={selectedPlatform} onValueChange={setSelectedPlatform}>
                    <SelectTrigger className="w-28 h-7 text-xs bg-[#0f1117] border-[#2a2d3a]">
                      <SelectValue placeholder="选择平台" />
                    </SelectTrigger>
                    <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                      <SelectItem value="tmall">天猫</SelectItem>
                      <SelectItem value="jd">京东</SelectItem>
                      <SelectItem value="pdd">拼多多</SelectItem>
                      <SelectItem value="meituan">美团</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent className="pt-0 flex-1 flex flex-col">
                {/* Input Mode Tabs */}
                <Tabs value={inputMode} onValueChange={(v: string) => setInputMode(v as "text" | "url" | "image")} className="flex-1 flex flex-col">
                  <TabsList className="bg-[#0f1117] border border-[#2a2d3a] h-8 mb-3">
                    <TabsTrigger value="text" className="text-xs h-6 data-[state=active]:bg-blue-600 data-[state=active]:text-white">文本输入</TabsTrigger>
                    <TabsTrigger value="url" className="text-xs h-6 data-[state=active]:bg-blue-600 data-[state=active]:text-white">文档链接</TabsTrigger>
                    <TabsTrigger value="image" className="text-xs h-6 data-[state=active]:bg-blue-600 data-[state=active]:text-white">图片上传</TabsTrigger>
                  </TabsList>

                  {/* Text Input */}
                  <TabsContent value="text" className="flex-1 flex flex-col mt-0">
                    <Textarea value={rulesText} onChange={(e) => { setRulesText(e.target.value); setSelectedTemplate(null); }}
                      placeholder="在此粘贴活动规则，或从上方选择模板..." className="flex-1 min-h-[200px] bg-[#0f1117] border-[#2a2d3a] text-slate-200 placeholder:text-slate-600 resize-none font-mono text-sm focus-visible:ring-blue-500/30" />
                    <div className="mt-2 flex items-center gap-2">
                      <label className="cursor-pointer text-xs text-slate-500 hover:text-slate-300 flex items-center gap-1">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/></svg>
                        上传文件
                        <input type="file" accept=".txt,.md,.doc,.docx,.pdf" className="hidden" onChange={handleFileUpload} />
                      </label>
                      <span className="text-xs text-slate-600">支持 .txt .md .doc .docx .pdf</span>
                    </div>
                  </TabsContent>

                  {/* URL / Document Link Input */}
                  <TabsContent value="url" className="flex-1 flex flex-col mt-0">
                    <div className="space-y-3 flex-1">
                      {/* Document Type Selector */}
                      <div>
                        <label className="text-xs text-slate-500 mb-1.5 block">文档来源</label>
                        <Select value={documentType} onValueChange={(v: string) => setDocumentType(v as "web" | "feishu" | "wecom" | "other")}>
                          <SelectTrigger className="w-full h-8 text-xs bg-[#0f1117] border-[#2a2d3a]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                            <SelectItem value="web">网页链接</SelectItem>
                            <SelectItem value="feishu">飞书文档</SelectItem>
                            <SelectItem value="wecom">企业微信文档</SelectItem>
                            <SelectItem value="other">其他文档(PDF/Office等)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* URL Input */}
                      <div>
                        <label className="text-xs text-slate-500 mb-1.5 block">
                          {documentType === "feishu" ? "飞书文档链接" : documentType === "wecom" ? "企微文档链接" : documentType === "web" ? "网页URL" : "文档URL"}
                        </label>
                        <div className="flex gap-2">
                          <Input value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)}
                            placeholder={
                              documentType === "feishu" ? "https://xxx.feishu.cn/docx/..." :
                              documentType === "wecom" ? "https://doc.weixin.qq.com/..." :
                              documentType === "web" ? "https://example.com/rules..." :
                              "https://example.com/document.pdf"
                            }
                            className="flex-1 h-8 text-xs bg-[#0f1117] border-[#2a2d3a] text-slate-200 placeholder:text-slate-600 focus-visible:ring-blue-500/30" />
                          <Button onClick={handleFetchUrl} disabled={isFetchingUrl || !documentUrl.trim()}
                            className="h-8 px-3 bg-blue-600 hover:bg-blue-500 text-white text-xs">
                            {isFetchingUrl ? "获取中..." : "获取"}
                          </Button>
                        </div>
                      </div>

                      {/* Tips for feishu/wecom */}
                      {(documentType === "feishu" || documentType === "wecom") && (
                        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                          <p className="text-xs text-amber-400 font-medium mb-1">
                            {documentType === "feishu" ? "飞书文档提示" : "企微文档提示"}
                          </p>
                          <p className="text-xs text-slate-400">
                            {documentType === "feishu"
                              ? "1. 确保文档已设置为「互联网可访问」或「组织内可访问」\n2. 如需登录访问，请在下方 Cookie 输入框填入登录凭证\n3. 飞书知识库文档请使用「网页链接」模式"
                              : "1. 确保文档已设置为「公开访问」或「组织内可访问」\n2. 如需登录访问，请在下方 Cookie 输入框填入登录凭证\n3. 仅支持公开分享链接"}
                          </p>
                        </div>
                      )}

                      {/* Cookie Input for auth-required docs */}
                      {(documentType === "feishu" || documentType === "wecom") && (
                        <div>
                          <label className="text-xs text-slate-500 mb-1.5 block">
                            登录凭证 Cookie <span className="text-slate-600">(可选，需登录访问时填写)</span>
                          </label>
                          <Input value={customCookies} onChange={(e) => setCustomCookies(e.target.value)}
                            placeholder="填入 Cookie 值，如：session=xxx; token=xxx"
                            className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a] text-slate-200 placeholder:text-slate-600 focus-visible:ring-blue-500/30" />
                        </div>
                      )}

                      {/* Supported formats hint */}
                      <div className="text-xs text-slate-600">
                        {documentType === "web" ? "支持：任意网页、HTML页面" :
                         documentType === "feishu" ? "支持：飞书云文档、飞书知识库页面" :
                         documentType === "wecom" ? "支持：企业微信文档、微盘文件" :
                         "支持：PDF、Word、Excel、PPT、CSV、TXT、EPUB"}
                      </div>
                    </div>
                  </TabsContent>

                  {/* Image Upload */}
                  <TabsContent value="image" className="flex-1 flex flex-col mt-0">
                    <div
                      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const file = e.dataTransfer.files[0]; if (file && file.type.startsWith("image/")) { const reader = new FileReader(); reader.onload = (ev) => { const result = ev.target?.result; if (typeof result === "string") { setImageDataList(prev => [...prev, result]); } }; reader.readAsDataURL(file); } }}
                      className="flex-1 min-h-[200px] border-2 border-dashed border-[#2a2d3a] rounded-lg flex flex-col items-center justify-center gap-2 hover:border-blue-500/50 transition-colors cursor-pointer"
                      onClick={() => document.getElementById("image-upload-input")?.click()}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
                      <p className="text-sm text-slate-400">拖拽图片到此处或点击上传</p>
                      <p className="text-xs text-slate-600">支持 JPG、PNG、GIF、WebP 格式</p>
                      <input id="image-upload-input" type="file" accept="image/*" multiple className="hidden"
                        onChange={(e) => { Array.from(e.target.files || []).forEach(file => { const reader = new FileReader(); reader.onload = (ev) => { const result = ev.target?.result; if (typeof result === "string") { setImageDataList(prev => [...prev, result]); } }; reader.readAsDataURL(file); }); e.target.value = ""; }} />
                    </div>
                    {imageDataList.length > 0 && (
                      <div className="mt-2 flex gap-2 flex-wrap">
                        {imageDataList.map((img, i) => (
                          <div key={i} className="relative group">
                            <img src={img} alt={`规则图片${i + 1}`} className="w-16 h-16 object-cover rounded border border-[#2a2d3a]" />
                            <button onClick={() => setImageDataList(prev => prev.filter((_, idx) => idx !== i))}
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">×</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>

                <div className="mt-3 flex gap-2">
                  <Button onClick={handleParse} disabled={isParsing || (!rulesText.trim() && !documentUrl.trim() && imageDataList.length === 0)} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white">
                    {isParsing ? <span className="flex items-center gap-2"><span className="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />解析中...</span> : "解析规则"}
                  </Button>
                  <Button variant="outline" onClick={() => { setRulesText(""); setSelectedTemplate(null); setParsedRules(null); setSuggestResult(null); setRiskPoints([]); setHumanConfirms([]); setComplianceResult(null); setError(null); setStreamingText(""); }}
                    className="border-[#2a2d3a] text-slate-400 hover:text-slate-200 hover:bg-[#2a2d3a]">清空</Button>
                </div>
              </CardContent>
            </Card>

            {/* Internal Rules Input */}
            {parsedRules && (
              <Card className="bg-[#1a1d27] border-violet-500/20">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium text-violet-400">📐 内部规则配置</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 mb-1 block">预期目标类型</label>
                      <Select value={internalRules.expectationType} onValueChange={(v) => setInternalRules((p) => ({ ...p, expectationType: v as "sales" | "revenue" }))}>
                        <SelectTrigger className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a]"><SelectValue /></SelectTrigger>
                        <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                          <SelectItem value="sales">销量</SelectItem>
                          <SelectItem value="revenue">收入</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 mb-1 block">目标值</label>
                      <Input value={internalRules.expectationTarget} onChange={(e) => setInternalRules((p) => ({ ...p, expectationTarget: e.target.value }))}
                        placeholder="如: 1000件 / 50万" className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a]" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 mb-1 block">主排序规则</label>
                      <Select value={internalRules.sortingPrimary} onValueChange={(v) => setInternalRules((p) => ({ ...p, sortingPrimary: v }))}>
                        <SelectTrigger className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a]"><SelectValue /></SelectTrigger>
                        <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                          <SelectItem value="historical_sales">历史销量</SelectItem>
                          <SelectItem value="margin">毛利</SelectItem>
                          <SelectItem value="price">售价</SelectItem>
                          <SelectItem value="cost">成本</SelectItem>
                          <SelectItem value="aov">客单价</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 mb-1 block">次排序规则</label>
                      <Select value={internalRules.sortingSecondary} onValueChange={(v) => setInternalRules((p) => ({ ...p, sortingSecondary: v }))}>
                        <SelectTrigger className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a]"><SelectValue /></SelectTrigger>
                        <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                          <SelectItem value="margin">毛利</SelectItem>
                          <SelectItem value="historical_sales">历史销量</SelectItem>
                          <SelectItem value="price">售价</SelectItem>
                          <SelectItem value="cost">成本</SelectItem>
                          <SelectItem value="aov">客单价</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 mb-1 block">目标客单价（元）</label>
                    <Input value={internalRules.aovTarget} onChange={(e) => setInternalRules((p) => ({ ...p, aovTarget: e.target.value }))}
                      placeholder="如: 500" className="h-8 text-xs bg-[#0f1117] border-[#2a2d3a]" />
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right Panel */}
          <div className="lg:col-span-3 overflow-y-auto max-h-[calc(100vh-140px)]">
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ActiveTab)}>
              <TabsList className="bg-[#1a1d27] border border-[#2a2d3a] w-full justify-start rounded-lg p-1 h-auto">
                <TabsTrigger value="rules" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white text-slate-400 px-4 py-2 text-sm">结构化规则</TabsTrigger>
                <TabsTrigger value="compliance" className="data-[state=active]:bg-amber-600 data-[state=active]:text-white text-slate-400 px-4 py-2 text-sm" disabled={!parsedRules}>合规检测</TabsTrigger>
                <TabsTrigger value="suggestions" className="data-[state=active]:bg-emerald-600 data-[state=active]:text-white text-slate-400 px-4 py-2 text-sm" disabled={!parsedRules}>选品建议</TabsTrigger>
              </TabsList>

              {error && <div className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">{error}</div>}

              {streamingText && (
                <div className="mt-4 p-4 rounded-lg bg-[#1a1d27] border border-[#2a2d3a]">
                  <div className="flex items-center gap-2 mb-2"><span className="inline-block w-2 h-2 rounded-full bg-blue-400 animate-pulse" /><span className="text-xs text-blue-400">AI 正在生成...</span></div>
                  <pre className="text-xs text-slate-400 whitespace-pre-wrap break-all font-mono max-h-[300px] overflow-auto">{streamingText}</pre>
                </div>
              )}

              {/* ========== Parsed Rules Tab ========== */}
              <TabsContent value="rules" className="mt-4">
                {!parsedRules && !isParsing && !streamingText && (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-600">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                    <p className="mt-4 text-sm">输入规则后点击「解析规则」开始</p>
                  </div>
                )}

                {parsedRules && (
                  <ScrollArea className="max-h-[calc(100vh-280px)]">
                    <div className="space-y-4">
                      {/* Header */}
                      <div className="flex items-center gap-3 p-4 rounded-lg bg-gradient-to-r from-blue-600/20 to-cyan-600/10 border border-blue-500/20">
                        <div className="text-2xl">💎</div>
                        <div>
                          <h3 className="font-semibold text-slate-100">{parsedRules.eventName || "活动规则"}</h3>
                          <p className="text-xs text-slate-400">平台：{platformLabels[parsedRules.platform] || parsedRules.platform || "未指定"}</p>
                        </div>
                        <div className="ml-auto flex gap-2">
                          {riskPoints.length > 0 && <Badge className="bg-red-500/20 text-red-400 border border-red-500/30">{riskPoints.length} 风险</Badge>}
                          <Button onClick={handleComplianceCheck} disabled={isComplianceChecking} size="sm" className="bg-amber-600 hover:bg-amber-500 text-white">
                            {isComplianceChecking ? "检测中..." : "合规检测"}
                          </Button>
                          <Button onClick={handleSuggest} disabled={isSuggesting} size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white">
                            {isSuggesting ? "生成中..." : "生成选品建议"}
                          </Button>
                        </div>
                      </div>

                      {/* Platform Rules - Table Style */}
                      {pr && (
                        <div className="space-y-5">
                          {/* Subsidies Table */}
                          {pr.subsidies?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>💰</span><span className="text-sm font-semibold text-cyan-400">平台补贴</span><Badge className="text-[10px] bg-cyan-500/10 text-cyan-400">{pr.subsidies.length} 项</Badge></div>
                              <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                <table className="w-full text-sm border-collapse">
                                  <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">补贴类型</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">计算逻辑</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">金额</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">状态</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th></tr></thead>
                                  <tbody>
                                    {pr.subsidies.map((s: { type: string; calculationLogic: string; amount: number | null; unit: string; isPending: boolean; sourceQuote?: string; sourceRef?: SourceRef }, i: number) => (
                                      <tr key={i} className={s.isPending ? "bg-amber-500/5" : ""}>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className="text-[10px] bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">{s.type}</Badge></td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-slate-300 text-xs">{s.calculationLogic}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-amber-400">{s.amount != null ? `${s.amount}${s.unit}` : "-"}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center">{s.isPending ? <Badge className="text-[10px] bg-amber-500/20 text-amber-400">待定</Badge> : <Badge className="text-[10px] bg-emerald-500/10 text-emerald-400">已确定</Badge>}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={s.sourceRef} sourceQuote={s.sourceQuote} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {/* Incentives Table */}
                          {pr.incentives?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>🎯</span><span className="text-sm font-semibold text-emerald-400">激励政策</span><Badge className="text-[10px] bg-emerald-500/10 text-emerald-400">{pr.incentives.length} 项</Badge></div>
                              <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                <table className="w-full text-sm border-collapse">
                                  <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">激励类型</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">金额/比例</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">触发条件</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th></tr></thead>
                                  <tbody>
                                    {pr.incentives.map((inc: { type: string; amount: number; unit: string; condition: string; sourceQuote?: string; sourceRef?: SourceRef }, i: number) => (
                                      <tr key={i}>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">{inc.type}</Badge></td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-emerald-400 font-bold">{inc.amount}{inc.unit}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-slate-400 text-xs">{inc.condition || "-"}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={inc.sourceRef} sourceQuote={inc.sourceQuote} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {/* Commissions Table */}
                          {pr.commissions?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>📊</span><span className="text-sm font-semibold text-violet-400">返佣阶梯</span></div>
                              {pr.commissions.map((c: { formula: string; tiers: { min: number; max: number | null; rate: number; unit: string }[]; sourceQuote?: string; sourceRef?: SourceRef }, ci: number) => (
                                <div key={ci} className="mb-2">
                                  <div className="flex items-center gap-2 mb-1.5">
                                    <p className="text-xs text-slate-400">计算公式: {c.formula}</p>
                                    <SourceRefBadge sourceRef={c.sourceRef} sourceQuote={c.sourceQuote} />
                                  </div>
                                  <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                    <table className="w-full text-sm border-collapse">
                                      <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">阶梯</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">GMV区间</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">返佣比例</th></tr></thead>
                                      <tbody>
                                        {c.tiers?.map((t: { min: number; max: number | null; rate: number; unit: string }, ti: number) => (
                                          <tr key={ti}>
                                            <td className="border border-[#2a2d3a] px-3 py-2 text-center text-slate-400">{ti + 1}</td>
                                            <td className="border border-[#2a2d3a] px-3 py-2 text-center text-slate-300 font-mono">¥{t.min.toLocaleString()}{t.max ? ` - ¥${t.max.toLocaleString()}` : " +"}</td>
                                            <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-violet-400 font-bold">{t.rate}{t.unit}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Traffic Table */}
                          {pr.traffic?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>🌐</span><span className="text-sm font-semibold text-blue-400">流量预估</span></div>
                              <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                <table className="w-full text-sm border-collapse">
                                  <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">流量来源</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">预估曝光PV</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">统计周期</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th></tr></thead>
                                  <tbody>
                                    {pr.traffic.map((t: { estimatedPV: number; source: string; period: string; sourceQuote?: string; sourceRef?: SourceRef }, i: number) => (
                                      <tr key={i}>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className="text-[10px] bg-blue-500/10 text-blue-400 border border-blue-500/20">{t.source}</Badge></td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-blue-400 font-bold">{(t.estimatedPV / 10000).toFixed(0)}万 PV</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center text-slate-400 text-xs">{t.period}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={t.sourceRef} sourceQuote={t.sourceQuote} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {/* Selection Limits Table */}
                          {pr.selectionLimits?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>🏷️</span><span className="text-sm font-semibold text-amber-400">选品限制</span></div>
                              <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                <table className="w-full text-sm border-collapse">
                                  <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">限制类型</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">SKU数量</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">活动售价</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">品类</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th></tr></thead>
                                  <tbody>
                                    {pr.selectionLimits.map((sl: { quantity: number | null; eventPrice: { maxPrice?: number; minPrice?: number; discountRate?: number }; categories: string[]; restrictionType: string; sourceQuote?: string; sourceRef?: SourceRef }, i: number) => (
                                      <tr key={i}>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className={`text-[10px] ${sl.restrictionType === "allow" ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"}`}>{sl.restrictionType === "allow" ? "允许" : "禁止"}</Badge></td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-slate-300">{sl.quantity ? `≤ ${sl.quantity}` : "-"}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center text-xs">{sl.eventPrice?.discountRate ? <span className="text-red-400 font-mono">≥{sl.eventPrice.discountRate}折</span> : sl.eventPrice?.maxPrice ? <span className="font-mono text-slate-300">¥{sl.eventPrice.minPrice?.toLocaleString() || 0} - ¥{sl.eventPrice.maxPrice.toLocaleString()}</span> : "-"}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center">{sl.categories?.length > 0 ? <div className="flex flex-wrap gap-1 justify-center">{sl.categories.map((c: string, ci: number) => <Badge key={ci} className="text-[10px] bg-[#2a2d3a] text-slate-400">{c}</Badge>)}</div> : <span className="text-slate-600">-</span>}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={sl.sourceRef} sourceQuote={sl.sourceQuote} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {/* Product Requirements Table */}
                          {pr.productRequirements?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 mb-2"><span>🖼️</span><span className="text-sm font-semibold text-slate-300">商品说明及图片要求</span></div>
                              <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                                <table className="w-full text-sm border-collapse">
                                  <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">类型</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">要求</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">必填</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th></tr></thead>
                                  <tbody>
                                    {pr.productRequirements.map((req: { type: string; requirement: string; isRequired: boolean; sourceQuote?: string; sourceRef?: SourceRef }, i: number) => (
                                      <tr key={i}>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className={`text-[10px] ${req.type === "image" ? "bg-purple-500/10 text-purple-400" : req.type === "description" ? "bg-blue-500/10 text-blue-400" : "bg-slate-500/10 text-slate-400"}`}>{req.type === "image" ? "图片" : req.type === "description" ? "说明" : "其他"}</Badge></td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-slate-300 text-xs">{req.requirement}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2 text-center">{req.isRequired ? <span className="text-red-400 font-bold">*</span> : <span className="text-slate-600">-</span>}</td>
                                        <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={req.sourceRef} sourceQuote={req.sourceQuote} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Risk Points */}
                      {riskPoints.length > 0 && (
                        <Card className="bg-[#1a1d27] border-red-500/20">
                          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-red-400">⚠ 风险提示</CardTitle></CardHeader>
                          <CardContent className="pt-0 space-y-2">
                            {riskPoints.map((rp, i) => (
                              <div key={i} className={`p-3 rounded-lg border ${riskLevelColors[rp.level] || ""}`}>
                                <div className="flex items-center gap-2 text-sm">
                                  <span className={`font-medium ${riskLevelAccents[rp.level]}`}>{riskLevelLabels[rp.level]}</span>
                                  <Badge className="text-[10px] bg-[#2a2d3a] text-slate-400">{riskTypeLabels[rp.type] || rp.type}</Badge>
                                </div>
                                <p className="text-sm text-slate-300 mt-1">{rp.description}</p>
                                {(rp.sourceQuote || rp.sourceRef) && (
                                  <div className="mt-1.5">
                                    <SourceRefBadge sourceRef={rp.sourceRef} sourceQuote={rp.sourceQuote} />
                                  </div>
                                )}
                                {rp.sensitiveWords && rp.sensitiveWords.length > 0 && (
                                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] text-amber-400">敏感词:</span>
                                    {rp.sensitiveWords.map((w, wi) => <Badge key={wi} className="text-[10px] bg-red-500/10 text-red-400 border border-red-500/20">{w}</Badge>)}
                                    {rp.detectedIn && <span className="text-[10px] text-slate-500">检测范围: {rp.detectedIn.join("、")}</span>}
                                  </div>
                                )}
                                {rp.lossAmount != null && <p className="text-xs text-red-400 mt-1">预估亏损: ¥{rp.lossAmount.toLocaleString()}{rp.lossThreshold ? ` (预警阈值: ¥${rp.lossThreshold.toLocaleString()})` : ""}</p>}
                                {rp.regulation && <p className="text-xs text-amber-400 mt-1">相关法规: {rp.regulation}</p>}
                                <p className="text-xs text-slate-500 mt-1">影响: {rp.impact}</p>
                                <p className="text-xs text-emerald-400/80 mt-0.5">建议: {rp.suggestion}</p>
                              </div>
                            ))}
                          </CardContent>
                        </Card>
                      )}

                      {/* Supplement Info - Large Textarea */}
                      <Card className="bg-[#1a1d27] border-blue-500/20">
                        <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-blue-400">补充信息</CardTitle></CardHeader>
                        <CardContent className="pt-0">
                          <p className="text-xs text-slate-400 mb-3">在下方输入补充信息（如内部规则、缺失数据、人工确认内容等），点击解析将自动填充到对应字段</p>
                          <textarea
                            value={supplementText}
                            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setSupplementText(e.target.value)}
                            placeholder={"示例：\n1. 客单价要求：黄金类目客单价不低于500元，银饰类目不低于200元\n2. 退货率数据：黄金类目退货率约3%，银饰约8%\n3. 复购率数据：钻石类目复购率约15%\n4. 内部选品排序：优先按毛利排序，其次按历史销量\n5. 活动预算：总补贴预算不超过5万元"}
                            className="w-full h-48 bg-[#0f1117] border border-slate-700/50 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:border-blue-500/50 focus:outline-none resize-y"
                          />
                          <div className="flex items-center justify-between mt-3">
                            <div className="text-xs text-slate-500">
                              {Object.keys(supplementInfo).filter(k => supplementInfo[k]).length > 0 && (
                                <span className="text-green-400">已填充 {Object.keys(supplementInfo).filter(k => supplementInfo[k]).length} 个字段</span>
                              )}
                            </div>
                            <Button
                              size="sm"
                              onClick={handleParseSupplement}
                              disabled={isParsingSupplement || !supplementText.trim()}
                              className="bg-blue-600 hover:bg-blue-700 text-white"
                            >
                              {isParsingSupplement ? (
                                <><span className="animate-spin mr-1">⏳</span> 解析填充中...</>
                              ) : (
                                "解析填充"
                              )}
                            </Button>
                          </div>
                        </CardContent>
                      </Card>

                      {/* Generic Rule Categories - Table Style */}
                      {(parsedRules.categories || []).map((cat: { name: string; rules: { field: string; operator: string; value: string; unit: string; description: string; sourceQuote?: string; sourceRef?: SourceRef }[] }, idx: number) => (
                        <div key={idx}>
                          <div className="flex items-center gap-2 mb-2"><span>{categoryIcons[cat.name] || "📌"}</span><span className="text-sm font-semibold text-slate-200">{cat.name}</span><Badge variant="secondary" className="bg-[#2a2d3a] text-slate-400 text-[10px]">{cat.rules.length} 条</Badge></div>
                          <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                            <table className="w-full text-sm border-collapse">
                              <thead><tr className="bg-[#1e2130]"><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">字段</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">条件</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">值</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">说明</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th><th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center min-w-[140px]">补充信息</th></tr></thead>
                              <tbody>
                                {cat.rules.map((rule: { field: string; operator: string; value: string; unit: string; description: string; sourceQuote?: string; sourceRef?: SourceRef }, rIdx: number) => {
                                  const key = `${idx}-${rIdx}`;
                                  return (
                                  <tr key={rIdx}>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center"><code className="text-xs font-mono px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">{rule.field}</code></td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center text-slate-400">{rule.operator}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center font-mono text-amber-400">{rule.value}{rule.unit && <span className="text-xs text-slate-500 ml-1">{rule.unit}</span>}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-slate-500 text-xs">{rule.description}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={rule.sourceRef} sourceQuote={rule.sourceQuote} /></td>
                                    <td className="border border-[#2a2d3a] px-2 py-1 text-center">
                                      {supplementInfo[key] ? (
                                        <span className="text-xs text-green-400">{supplementInfo[key]}</span>
                                      ) : (
                                        <span className="text-xs text-slate-600">—</span>
                                      )}
                                    </td>
                                  </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </TabsContent>

              {/* ========== Compliance Check Tab (Agent 2) ========== */}
              <TabsContent value="compliance" className="mt-4">
                {!complianceResult && !isComplianceChecking && !streamingText && (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-600">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M9 12l2 2 4-4" /><circle cx="12" cy="12" r="10" /></svg>
                    <p className="mt-4 text-sm">解析规则后点击「合规检测」开始</p>
                  </div>
                )}

                {complianceResult && (
                  <ScrollArea className="max-h-[calc(100vh-280px)]">
                    <div className="space-y-4">
                      {/* Summary Cards */}
                      {complianceResult.summary && (
                        <div className="grid grid-cols-3 gap-3">
                          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-center">
                            <div className="text-2xl font-bold text-amber-400">{complianceResult.summary.highRisks || 0}</div>
                            <div className="text-xs text-slate-400 mt-1">高风险项</div>
                          </div>
                          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-center">
                            <div className="text-2xl font-bold text-red-400">{complianceResult.summary.pendingConfirms || 0}</div>
                            <div className="text-xs text-slate-400 mt-1">待确认项</div>
                          </div>
                          <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/20 text-center">
                            <div className="text-2xl font-bold text-blue-400">{complianceResult.summary.complianceScore || 0}</div>
                            <div className="text-xs text-slate-400 mt-1">合规评分</div>
                          </div>
                        </div>
                      )}

                      {/* Checklist Table */}
                      {complianceResult.checklist && complianceResult.checklist.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 mb-2"><span>📋</span><span className="text-sm font-semibold text-blue-400">检查清单</span><Badge className="text-[10px] bg-blue-500/10 text-blue-400">{complianceResult.checklist.length} 项</Badge></div>
                          <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                            <table className="w-full text-sm border-collapse">
                              <thead><tr className="bg-[#1e2130]">
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center w-16">状态</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">检查项</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">类别</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">判定依据</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">计算公式</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th>
                              </tr></thead>
                              <tbody>
                                {complianceResult.checklist.map((cl: ChecklistItem) => (
                                  <tr key={cl.id} className="hover:bg-[#1e2130]/50">
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center">
                                      <Badge className={`text-[10px] ${cl.status === "confirmed" ? "bg-emerald-500/20 text-emerald-400" : cl.status === "failed" ? "bg-red-500/20 text-red-400" : "bg-slate-500/20 text-slate-400"}`}>
                                        {cl.status === "confirmed" ? "通过" : cl.status === "failed" ? "不通过" : "待检查"}
                                      </Badge>
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-slate-300 text-xs">{cl.item}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className="text-[10px] bg-blue-500/10 text-blue-400">{cl.category}</Badge></td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs text-slate-400 max-w-[200px]">{cl.basis || "-"}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs font-mono text-amber-400 max-w-[200px]">
                                      {cl.calculationFormula ? (
                                        <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left cursor-help">{cl.calculationFormula}</TooltipTrigger><TooltipContent className="max-w-sm bg-[#1a1d27] border-[#2a2d3a] text-slate-300"><p className="text-xs font-mono">{cl.calculationFormula}</p></TooltipContent></Tooltip></TooltipProvider>
                                      ) : "-"}
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={cl.sourceRef} sourceQuote={cl.sourceQuote} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Risk Points Table */}
                      {complianceResult.riskPoints && complianceResult.riskPoints.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 mb-2"><span>⚠️</span><span className="text-sm font-semibold text-red-400">风险提示</span><Badge className="text-[10px] bg-red-500/10 text-red-400">{complianceResult.riskPoints.length} 项</Badge></div>
                          <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                            <table className="w-full text-sm border-collapse">
                              <thead><tr className="bg-[#1e2130]">
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center w-16">等级</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">风险描述</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">类型</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">判定依据</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">计算公式</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">建议</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th>
                              </tr></thead>
                              <tbody>
                                {complianceResult.riskPoints.map((rp: RiskPoint, i: number) => (
                                  <tr key={i} className={rp.level === "high" ? "bg-red-500/5" : rp.level === "medium" ? "bg-amber-500/5" : ""}>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center">
                                      <Badge className={`text-[10px] ${rp.level === "high" ? "bg-red-500/20 text-red-400" : rp.level === "medium" ? "bg-amber-500/20 text-amber-400" : "bg-blue-500/20 text-blue-400"}`}>
                                        {rp.level === "high" ? "高" : rp.level === "medium" ? "中" : "低"}
                                      </Badge>
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-slate-300 text-xs">{rp.title || rp.description}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center"><Badge className="text-[10px] bg-red-500/10 text-red-400">{riskTypeLabels[rp.type] || rp.type}</Badge></td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs text-slate-400 max-w-[200px]">{rp.basis || "-"}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs font-mono text-amber-400 max-w-[200px]">
                                      {rp.calculationFormula ? (
                                        <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left cursor-help">{rp.calculationFormula}</TooltipTrigger><TooltipContent className="max-w-sm bg-[#1a1d27] border-[#2a2d3a] text-slate-300"><p className="text-xs font-mono">{rp.calculationFormula}</p></TooltipContent></Tooltip></TooltipProvider>
                                      ) : "-"}
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs text-slate-400 max-w-[150px]">{rp.suggestion || "-"}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={rp.sourceRef} sourceQuote={rp.sourceQuote} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Human Confirm Items Table */}
                      {complianceResult.humanConfirmItems && complianceResult.humanConfirmItems.length > 0 && (
                        <div>
                          <div className="flex items-center gap-2 mb-2"><span>🤔</span><span className="text-sm font-semibold text-amber-400">人工确认</span><Badge className="text-[10px] bg-amber-500/10 text-amber-400">{complianceResult.humanConfirmItems.length} 项</Badge></div>
                          <div className="overflow-x-auto border border-[#2a2d3a] rounded-lg">
                            <table className="w-full text-sm border-collapse">
                              <thead><tr className="bg-[#1e2130]">
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center w-16">优先级</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">确认项</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">确认依据</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">计算公式</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">选项</th>
                                <th className="border border-[#2a2d3a] px-3 py-2 text-slate-400 font-medium text-center">原文引用</th>
                              </tr></thead>
                              <tbody>
                                {complianceResult.humanConfirmItems.map((hc: HumanConfirmItem) => (
                                  <tr key={hc.id} className="hover:bg-[#1e2130]/50">
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-center">
                                      <Badge className={`text-[10px] ${hc.priority === "high" ? "bg-red-500/20 text-red-400" : hc.priority === "medium" ? "bg-amber-500/20 text-amber-400" : "bg-slate-500/20 text-slate-400"}`}>
                                        {hc.priority === "high" ? "高" : hc.priority === "medium" ? "中" : "低"}
                                      </Badge>
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-slate-300 text-xs">{hc.title || hc.field || hc.reason}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs text-slate-400 max-w-[200px]">{hc.basis || "-"}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs font-mono text-amber-400 max-w-[200px]">
                                      {hc.calculationFormula ? (
                                        <TooltipProvider><Tooltip><TooltipTrigger className="truncate block text-left cursor-help">{hc.calculationFormula}</TooltipTrigger><TooltipContent className="max-w-sm bg-[#1a1d27] border-[#2a2d3a] text-slate-300"><p className="text-xs font-mono">{hc.calculationFormula}</p></TooltipContent></Tooltip></TooltipProvider>
                                      ) : "-"}
                                    </td>
                                    <td className="border border-[#2a2d3a] px-3 py-2 text-xs text-slate-400">{hc.options?.join(" / ") || "-"}</td>
                                    <td className="border border-[#2a2d3a] px-3 py-2"><SourceRefBadge sourceRef={hc.sourceRef} sourceQuote={hc.sourceQuote} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  </ScrollArea>
                )}
              </TabsContent>

              {/* ========== Suggestions Tab ========== */}
              <TabsContent value="suggestions" className="mt-4">
                {!suggestResult && !isSuggesting && !streamingText && (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-600"><p className="text-sm">请先解析规则后生成选品建议</p></div>
                )}
                {suggestResult && (
                  <ScrollArea className="max-h-[calc(100vh-280px)]">
                    <div className="space-y-4">
                      {/* Summary */}
                      <div className="p-4 rounded-lg bg-gradient-to-r from-emerald-600/20 to-teal-600/10 border border-emerald-500/20">
                        <div className="flex items-center gap-2 mb-2"><span className="text-lg">💡</span><h3 className="font-semibold text-slate-100">选品方向</h3></div>
                        <p className="text-sm text-slate-300">{suggestResult.summary}</p>
                        <div className="mt-3 flex gap-2">

                        </div>
                      </div>

                      {/* SOP Results */}
                      {suggestResult.sopResults?.length > 0 && suggestResult.sopResults.map((sop: { sopType: string; sopTitle: string; steps: { step: number; title: string; description: string; status: string; result?: string }[]; candidateProducts: { productId: string; name: string; score: number; metrics: { inventory: number; margin: number; cost: number; returnRate: number; repurchaseRate: number; historicalSales?: number; aov?: number; estimatedTraffic?: number; estimatedSubsidy?: number; estimatedIncentive?: number; estimatedProfit?: number; estimatedSales?: number; estimatedConversionRate?: number }; channelFit: string[]; recommendation: string }[]; tierTables: { name: string; type: string; tiers: { level: string; condition: string; value: number; unit: string; placeholder?: string }[]; needsHumanConfirm: boolean; confirmedBy?: string }[]; finalSelection: string[]; profitSummary?: { totalEstimatedProfit: number; totalTrafficExposure?: number; totalEstimatedSales?: number; totalSubsidyIncome: number; totalIncentiveIncome: number; avgMargin: number; avgConversionRate?: number; riskLevel: string } }, sopIdx: number) => (
                        <div key={sopIdx} className="space-y-3">
                          <Card className="bg-[#1a1d27] border-blue-500/20">
                            <CardHeader className="pb-2">
                              <CardTitle className="text-sm font-medium flex items-center gap-2">
                                <span className="text-blue-400">🔄</span>
                                <span className="text-blue-400">{sop.sopTitle}</span>
                                {sop.profitSummary && (
                                  <Badge className={`text-[10px] ml-auto ${sop.profitSummary.riskLevel === "low" ? "bg-emerald-500/20 text-emerald-400" : sop.profitSummary.riskLevel === "medium" ? "bg-amber-500/20 text-amber-400" : "bg-red-500/20 text-red-400"}`}>
                                    风险: {sop.profitSummary.riskLevel === "low" ? "低" : sop.profitSummary.riskLevel === "medium" ? "中" : "高"}
                                  </Badge>
                                )}
                              </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-0 space-y-4">
                              {/* SOP Steps */}
                              <div className="space-y-2">
                                {sop.steps?.map((step: { step: number; title: string; description: string; status: string; result?: string }, si: number) => {
                                  const statusCfg: Record<string, { color: string; icon: string }> = {
                                    completed: { color: "text-emerald-400", icon: "✓" },
                                    in_progress: { color: "text-blue-400", icon: "→" },
                                    needs_confirm: { color: "text-amber-400", icon: "!" },
                                    pending: { color: "text-slate-500", icon: "○" },
                                  };
                                  const sc = statusCfg[step.status] || statusCfg.pending;
                                  return (
                                    <div key={si} className="flex items-start gap-3 p-2.5 rounded-md bg-[#0f1117] border border-[#1e2130]">
                                      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-[#2a2d3a] text-[10px] shrink-0 mt-0.5">{step.step}</div>
                                      <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                          <span className="text-sm text-slate-200">{step.title}</span>
                                          <span className={`${sc.color} text-xs`}>{sc.icon} {step.status === "needs_confirm" ? "需人工确认" : step.status === "completed" ? "已完成" : step.status === "in_progress" ? "进行中" : "待执行"}</span>
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5">{step.description}</p>
                                        {step.result && <p className="text-xs text-blue-400 mt-1">{step.result}</p>}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Profit Summary */}
                              {sop.profitSummary && (
                                <div className="grid grid-cols-4 gap-3">
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">预估总利润</p>
                                    <p className="text-lg font-mono font-bold text-emerald-400 mt-1">¥{sop.profitSummary.totalEstimatedProfit?.toLocaleString()}</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">预估曝光PV</p>
                                    <p className="text-lg font-mono font-bold text-purple-400 mt-1">{sop.profitSummary.totalTrafficExposure?.toLocaleString()}</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">预估总销量</p>
                                    <p className="text-lg font-mono font-bold text-orange-400 mt-1">{sop.profitSummary.totalEstimatedSales?.toLocaleString()}</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">预估转化率</p>
                                    <p className="text-lg font-mono font-bold text-pink-400 mt-1">{sop.profitSummary.avgConversionRate}%</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">补贴收入</p>
                                    <p className="text-lg font-mono font-bold text-cyan-400 mt-1">¥{sop.profitSummary.totalSubsidyIncome?.toLocaleString()}</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">激励收入</p>
                                    <p className="text-lg font-mono font-bold text-amber-400 mt-1">¥{sop.profitSummary.totalIncentiveIncome?.toLocaleString()}</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">平均毛利率</p>
                                    <p className="text-lg font-mono font-bold text-blue-400 mt-1">{sop.profitSummary.avgMargin}%</p>
                                  </div>
                                  <div className="p-3 rounded-lg bg-[#0f1117] border border-[#1e2130]">
                                    <p className="text-[10px] text-slate-500">风险等级</p>
                                    <p className={`text-lg font-mono font-bold mt-1 ${sop.profitSummary.riskLevel === 'high' ? 'text-red-400' : sop.profitSummary.riskLevel === 'medium' ? 'text-amber-400' : 'text-emerald-400'}`}>{sop.profitSummary.riskLevel === 'high' ? '高风险' : sop.profitSummary.riskLevel === 'medium' ? '中风险' : '低风险'}</p>
                                  </div>
                                </div>
                              )}

                              {/* Candidate Products Table */}
                              {sop.candidateProducts?.length > 0 && (
                                <div>
                                  <div className="flex items-center justify-between mb-3">
                                    <p className="text-sm font-medium text-slate-300">候选商品 — 请勾选确认后执行选品</p>
                                    <div className="flex items-center gap-3">
                                      <span className="text-xs text-slate-500">已选 {confirmedProductIds.length}/{sop.candidateProducts.length}</span>
                                      <Button size="sm" className="h-7 text-xs bg-blue-600 hover:bg-blue-700"
                                        disabled={confirmedProductIds.length === 0 || isExecuting}
                                        onClick={() => { setSuggestResult(prev => prev); handleConfirmAndExecute(); }}>
                                        {isExecuting ? "执行中..." : "确认选品并执行"}
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-7 text-xs border-[#2a2d3a] text-slate-400 hover:text-slate-200"
                                        onClick={() => setConfirmedProductIds(sop.candidateProducts.map((cp: { productId: string }) => cp.productId))}>
                                        全选
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-7 text-xs border-[#2a2d3a] text-slate-400 hover:text-slate-200"
                                        onClick={() => setConfirmedProductIds([])}>
                                        清空
                                      </Button>
                                    </div>
                                  </div>
                                  <div className="overflow-x-auto rounded border border-[#2a2d3a]">
                                    <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                                      <thead>
                                        <tr className="bg-[#1a1d27]">
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] w-10">
                                            <input type="checkbox" className="accent-blue-500"
                                              checked={confirmedProductIds.length === sop.candidateProducts.length && sop.candidateProducts.length > 0}
                                              ref={(el) => { if (el) el.indeterminate = confirmedProductIds.length > 0 && confirmedProductIds.length < sop.candidateProducts.length; }}
                                              onChange={() => setConfirmedProductIds(prev =>
                                                prev.length === sop.candidateProducts.length ? [] : sop.candidateProducts.map((cp: { productId: string }) => cp.productId)
                                              )} />
                                          </th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">商品ID</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] min-w-[140px]">商品名称</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">售价</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">平台佣金</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">平台服务费</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] min-w-[130px]">成本(库存+退货+复购)</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">好评率</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估曝光PV</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估转化率</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估销量</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估补贴(元)</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估利润</th>
                                          <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">毛利率</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {sop.candidateProducts.map((cp: { productId: string; name: string; score: number; metrics: { inventory: number; margin: number; cost: number; returnRate: number; repurchaseRate: number; historicalSales?: number; aov?: number; estimatedTraffic?: number; estimatedSubsidy?: number; estimatedIncentive?: number; estimatedProfit?: number; estimatedSales?: number; estimatedConversionRate?: number }; channelFit: string[]; recommendation: string }, cpi: number) => {
                                          const isChecked = confirmedProductIds.includes(cp.productId);
                                          const isSelected = sop.finalSelection?.includes(cp.productId);
                                          const salePrice = cp.metrics.aov || cp.metrics.historicalSales || 0;
                                          const commissionRate = 0.05;
                                          const serviceFee = Math.round(salePrice * commissionRate * 100) / 100;
                                          const costTotal = Math.round((cp.metrics.cost + cp.metrics.inventory * 0.5 + cp.metrics.returnRate * salePrice * 0.01) * 100) / 100;
                                          const profit = cp.metrics.estimatedProfit != null ? cp.metrics.estimatedProfit : Math.round((salePrice - serviceFee - costTotal) * 100) / 100;
                                          const isLoss = profit < 0;
                                          return (
                                            <tr key={cpi} className={`${isChecked ? "bg-blue-500/8" : "bg-[#0f1117]"} hover:bg-[#1a1d27] transition-colors cursor-pointer`}
                                              onClick={() => toggleProductConfirm(cp.productId)}>
                                              <td className="px-4 py-2.5 text-center border border-[#2a2d3a]" onClick={(e) => e.stopPropagation()}>
                                                <input type="checkbox" className="accent-blue-500"
                                                  checked={isChecked}
                                                  onChange={() => toggleProductConfirm(cp.productId)} />
                                              </td>
                                              <td className="px-4 py-2.5 text-center font-mono text-slate-200 border border-[#2a2d3a]">{cp.productId}</td>
                                              <td className="px-4 py-2.5 text-center text-slate-200 border border-[#2a2d3a] max-w-[180px] truncate" title={cp.name}>{cp.name}</td>
                                              <td className={`px-4 py-2.5 text-center font-mono border border-[#2a2d3a] ${isSelected ? "bg-blue-500/10 text-slate-100" : "text-slate-200"}`}>{salePrice > 0 ? `¥${salePrice.toLocaleString()}` : "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-slate-300 border border-[#2a2d3a]">{(commissionRate * 100).toFixed(0)}%</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-slate-300 border border-[#2a2d3a]">{serviceFee > 0 ? `¥${serviceFee.toLocaleString()}` : "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-slate-300 border border-[#2a2d3a]">{costTotal > 0 ? `¥${costTotal.toLocaleString()}` : "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono border border-[#2a2d3a]">
                                                <span className={(cp.metrics as any).positiveReviewRate >= 98 ? "text-emerald-400" : (cp.metrics as any).positiveReviewRate >= 95 ? "text-slate-200" : (cp.metrics as any).positiveReviewRate >= 90 ? "text-amber-400" : "text-red-400"}>
                                                  {(cp.metrics as any).positiveReviewRate != null ? `${(cp.metrics as any).positiveReviewRate}%` : "-"}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2.5 text-center font-mono text-purple-400 border border-[#2a2d3a]">{cp.metrics.estimatedTraffic?.toLocaleString() || "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-blue-300 border border-[#2a2d3a]">{cp.metrics.estimatedConversionRate != null ? `${(cp.metrics.estimatedConversionRate * 100).toFixed(1)}%` : "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-green-400 border border-[#2a2d3a]">{cp.metrics.estimatedSales != null ? cp.metrics.estimatedSales.toLocaleString() : (cp.metrics.estimatedTraffic && cp.metrics.estimatedConversionRate ? Math.round(cp.metrics.estimatedTraffic * cp.metrics.estimatedConversionRate).toLocaleString() : "-")}</td>
                                              <td className="px-4 py-2.5 text-center font-mono text-cyan-400 border border-[#2a2d3a]">{cp.metrics.estimatedSubsidy != null ? `¥${cp.metrics.estimatedSubsidy.toLocaleString()}` : "-"}</td>
                                              <td className={`px-4 py-2.5 text-center font-mono font-semibold border border-[#2a2d3a] ${isLoss ? "text-red-400" : "text-emerald-400"}`}>{isLoss ? `-¥${Math.abs(profit).toLocaleString()}` : profit > 0 ? `¥${profit.toLocaleString()}` : "-"}</td>
                                              <td className="px-4 py-2.5 text-center font-mono border border-[#2a2d3a]">
                                                <span className={cp.metrics.margin < 0 ? "text-red-400" : cp.metrics.margin >= 30 ? "text-emerald-400" : "text-amber-400"}>{cp.metrics.margin}%</span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {/* Tier Tables with Input */}
                              {sop.tierTables?.length > 0 && (
                                <div className="space-y-3">
                                  {sop.tierTables.map((tt: { name: string; type: string; tiers: { level: string; condition: string; value: number; unit: string; placeholder?: string }[]; needsHumanConfirm: boolean; confirmedBy?: string }, tti: number) => (
                                    <div key={tti} className={`p-3 rounded-lg border ${tt.needsHumanConfirm ? "border-amber-500/20 bg-amber-500/5" : "border-emerald-500/20 bg-emerald-500/5"}`}>
                                      <div className="flex items-center gap-2 mb-3">
                                        <span className="text-sm font-medium text-amber-400">{tt.name}</span>
                                        {tt.needsHumanConfirm && <Badge className="text-[10px] bg-amber-500/20 text-amber-400 border border-amber-500/30">需人工确认</Badge>}
                                        {tt.confirmedBy === "human" && <Badge className="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">已人工确认</Badge>}
                                      </div>
                                      <div className="overflow-x-auto rounded border border-[#2a2d3a]">
                                        <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                                          <thead>
                                            <tr className="bg-[#1a1d27]">
                                              <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">阶梯</th>
                                              <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] min-w-[200px]">触发条件</th>
                                              <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] w-44">
                                                {tt.type === "traffic_subsidy"
                                                  ? (tt.needsHumanConfirm ? "曝光PV（请输入）" : "曝光PV")
                                                  : tt.type === "per_unit_subsidy"
                                                  ? (tt.needsHumanConfirm ? "每件补贴（请输入）" : "每件补贴")
                                                  : tt.type === "tiered_commission"
                                                  ? (tt.needsHumanConfirm ? "返佣比例（请输入）" : "返佣比例")
                                                  : (tt.needsHumanConfirm ? "激励金额（请输入）" : "激励金额")}
                                              </th>
                                              <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a] w-20">单位</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {tt.tiers?.map((tier: { level: string; condition: string; value: number; unit: string; placeholder?: string }, ti: number) => (
                                              <tr key={ti} className="bg-[#0f1117]">
                                                <td className="px-4 py-2.5 text-center text-slate-400 border border-[#2a2d3a]">{tier.level}</td>
                                                <td className="px-4 py-2.5 text-center text-slate-200 border border-[#2a2d3a]">{tier.condition}</td>
                                                <td className="px-4 py-2.5 text-center border border-[#2a2d3a]">
                                                  {tt.needsHumanConfirm ? (
                                                    <div className="flex items-center justify-center gap-1">
                                                      <Input
                                                        type="number"
                                                        placeholder={tier.placeholder || "请输入"}
                                                        defaultValue={tier.value || ""}
                                                        className="h-8 text-sm text-center font-mono bg-[#1a1d27] border-[#2a2d3a] w-32 mx-auto"
                                                        data-tier-table-idx={tti}
                                                        data-tier-idx={ti}
                                                        onChange={(e) => {
                                                          const val = e.target.value;
                                                          setTierInputs(prev => ({
                                                            ...prev,
                                                            [`${sopIdx}-${tti}-${ti}`]: val ? Number(val) : undefined,
                                                          }));
                                                        }}
                                                      />
                                                      {tt.type === "tiered_commission" && <span className="text-slate-400 text-xs">%</span>}
                                                    </div>
                                                  ) : (
                                                    <span className="font-mono text-slate-200">
                                                      {tt.type === "tiered_commission" ? `${tier.value}%` : tier.value}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="px-4 py-2.5 text-center text-slate-500 border border-[#2a2d3a]">
                                                  {tt.type === "traffic_subsidy" ? "曝光PV" : tt.type === "per_unit_subsidy" ? "元/件" : tt.type === "tiered_commission" ? "%" : "元"}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  ))}

                                  {/* Recalculate Button */}
                                  {sop.tierTables.some((tt: { needsHumanConfirm: boolean }) => tt.needsHumanConfirm) && (
                                    <div className="flex items-center gap-3 p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                      <div className="flex-1">
                                        <p className="text-xs text-slate-400">填写阶梯表数据后，点击重新计算以更新选品结果</p>
                                        {Object.keys(tierInputs).length > 0 && (
                                          <p className="text-[10px] text-emerald-400 mt-1">已填写 {Object.keys(tierInputs).length} 项</p>
                                        )}
                                      </div>
                                      <Button
                                        onClick={handleRecalculate}
                                        disabled={isSuggesting || Object.keys(tierInputs).length === 0}
                                        size="sm"
                                        className="bg-amber-600 hover:bg-amber-500 text-white"
                                      >
                                        {isSuggesting ? "计算中..." : "重新计算"}
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </CardContent>
                          </Card>
                        </div>
                      ))}

                      {/* Suggestions */}
                      {(suggestResult.suggestions || []).map((sug: ProductSuggestion, idx: number) => (
                        <Card key={idx} className="bg-[#1a1d27] border-[#2a2d3a]">
                          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium flex items-center gap-2"><span className="text-slate-200">{sug.category}</span><Badge className={`text-xs border ${priorityColors[sug.priority] || ""}`}>{priorityLabels[sug.priority]}</Badge>{sug.skuLimit && <Badge className="text-xs bg-[#2a2d3a] text-slate-400">限 {sug.skuLimit} SKU</Badge>}</CardTitle></CardHeader>
                          <CardContent className="pt-0 space-y-3">
                            <p className="text-sm text-slate-300">{sug.reason}</p>
                            {sug.keyMetrics?.length > 0 && <div className="space-y-1.5"><p className="text-xs font-medium text-slate-400">关键指标</p>{sug.keyMetrics.map((m, mIdx) => <div key={mIdx} className="flex items-center gap-2 text-xs p-2 rounded bg-[#0f1117] border border-[#1e2130]"><span className="text-blue-400 font-mono">{m.metric}</span><span className="text-slate-500">≥</span><span className="text-amber-400">{m.requirement}</span><span className="text-slate-600 ml-auto">{m.tip}</span></div>)}</div>}
                            {sug.recommendedTags?.length > 0 && <div className="flex flex-wrap gap-1.5">{sug.recommendedTags.map((tag, tIdx) => <Badge key={tIdx} className="text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20">{tag}</Badge>)}</div>}
                            {sug.riskPoints?.length > 0 && <div className="space-y-1"><p className="text-xs font-medium text-amber-400">⚠ 风险</p>{sug.riskPoints.map((risk, rIdx) => <p key={rIdx} className="text-xs text-amber-400/80 pl-2 border-l-2 border-amber-500/30">{risk}</p>)}</div>}
                          </CardContent>
                        </Card>
                      ))}
                      {suggestResult.avoidList?.length > 0 && (
                        <Card className="bg-[#1a1d27] border-red-500/20">
                          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-red-400">🚫 排除清单</CardTitle></CardHeader>
                          <CardContent className="pt-0 space-y-2">{suggestResult.avoidList.map((item: { type: string; reason: string }, idx: number) => <div key={idx} className="p-2.5 rounded bg-red-500/5 border border-red-500/10"><p className="text-sm text-red-400 font-medium">{item.type}</p><p className="text-xs text-red-400/70 mt-0.5">{item.reason}</p></div>)}</CardContent>
                        </Card>
                      )}

                      {/* Execution Result — User Confirmed Selection */}
                      {executionResult && (
                        <Card className="bg-[#1a1d27] border-emerald-500/30 mt-4">
                          <CardHeader className="pb-2">
                            <div className="flex items-center gap-2">
                              <CardTitle className="text-sm font-medium text-emerald-400">✅ 选品执行结果</CardTitle>
                              <Badge className="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">已确认</Badge>
                            </div>
                          </CardHeader>
                          <CardContent className="pt-0 space-y-4">
                            {/* Profit Summary */}
                            {executionResult.profitSummary && (
                              <div className="grid grid-cols-5 gap-3">
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">预估总利润</p>
                                  <p className="text-lg font-mono font-bold text-emerald-400 mt-1">¥{executionResult.profitSummary.totalEstimatedProfit?.toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">预估曝光PV</p>
                                  <p className="text-lg font-mono font-bold text-purple-400 mt-1">{executionResult.profitSummary.totalTrafficExposure?.toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">预估总销量</p>
                                  <p className="text-lg font-mono font-bold text-orange-400 mt-1">{executionResult.profitSummary.totalEstimatedSales?.toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">预估转化率</p>
                                  <p className="text-lg font-mono font-bold text-pink-400 mt-1">{executionResult.profitSummary.avgConversionRate}%</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">补贴收入</p>
                                  <p className="text-lg font-mono font-bold text-cyan-400 mt-1">¥{executionResult.profitSummary.totalSubsidyIncome?.toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">激励收入</p>
                                  <p className="text-lg font-mono font-bold text-amber-400 mt-1">¥{executionResult.profitSummary.totalIncentiveIncome?.toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                                  <p className="text-xs text-slate-500">平均毛利</p>
                                  <p className="text-lg font-mono font-bold text-blue-400 mt-1">{executionResult.profitSummary.avgMargin}%</p>
                                </div>
                              </div>
                            )}
                            {/* Confirmed Product Table */}
                            {executionResult.confirmedProducts?.length > 0 && (
                              <div className="overflow-x-auto rounded border border-[#2a2d3a]">
                                <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                                  <thead>
                                    <tr className="bg-[#1a1d27]">
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">商品ID</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">商品名称</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">可用库存</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">单位利润</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">毛利率</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估收入</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">预估利润</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">渠道分配</th>
                                      <th className="px-4 py-2.5 text-center text-slate-300 font-semibold border border-[#2a2d3a]">风险备注</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {executionResult.confirmedProducts.map((cp: { productId: string; name: string; confirmedMetrics: { availableStock: number; unitProfit: number; margin: number; estimatedRevenue: number; estimatedProfit: number; estimatedSubsidy: number; estimatedIncentive: number }; channelAssignments: { channel: string; storeId: string }[]; riskNotes: string[] }, i: number) => (
                                      <tr key={i} className="bg-emerald-500/5 hover:bg-emerald-500/10 transition-colors">
                                        <td className="px-4 py-2.5 text-center font-mono text-slate-200 border border-[#2a2d3a]">{cp.productId}</td>
                                        <td className="px-4 py-2.5 text-center text-slate-200 border border-[#2a2d3a] max-w-[140px] truncate" title={cp.name}>{cp.name}</td>
                                        <td className="px-4 py-2.5 text-center font-mono text-slate-200 border border-[#2a2d3a]">{cp.confirmedMetrics.availableStock}</td>
                                        <td className={`px-4 py-2.5 text-center font-mono font-semibold border border-[#2a2d3a] ${cp.confirmedMetrics.unitProfit < 0 ? "text-red-400" : "text-emerald-400"}`}>{cp.confirmedMetrics.unitProfit < 0 ? `-¥${Math.abs(cp.confirmedMetrics.unitProfit).toLocaleString()}` : `¥${cp.confirmedMetrics.unitProfit.toLocaleString()}`}</td>
                                        <td className="px-4 py-2.5 text-center font-mono border border-[#2a2d3a]"><span className={cp.confirmedMetrics.margin < 0 ? "text-red-400" : cp.confirmedMetrics.margin >= 30 ? "text-emerald-400" : "text-amber-400"}>{cp.confirmedMetrics.margin}%</span></td>
                                        <td className="px-4 py-2.5 text-center font-mono text-slate-200 border border-[#2a2d3a]">¥{cp.confirmedMetrics.estimatedRevenue.toLocaleString()}</td>
                                        <td className={`px-4 py-2.5 text-center font-mono font-semibold border border-[#2a2d3a] ${cp.confirmedMetrics.estimatedProfit < 0 ? "text-red-400" : "text-emerald-400"}`}>{cp.confirmedMetrics.estimatedProfit < 0 ? `-¥${Math.abs(cp.confirmedMetrics.estimatedProfit).toLocaleString()}` : `¥${cp.confirmedMetrics.estimatedProfit.toLocaleString()}`}</td>
                                        <td className="px-4 py-2.5 text-center text-slate-300 border border-[#2a2d3a]">{cp.channelAssignments.map(a => a.channel).join(", ")}</td>
                                        <td className="px-4 py-2.5 text-left text-xs text-amber-400 border border-[#2a2d3a] max-w-[160px]">{cp.riskNotes.length > 0 ? cp.riskNotes.join("; ") : "无"}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            {/* Warnings */}
                            {executionResult.warnings?.length > 0 && (
                              <div className="space-y-1.5">
                                {executionResult.warnings.map((w: string, i: number) => (
                                  <div key={i} className="flex items-start gap-2 p-2 rounded bg-amber-500/5 border border-amber-500/10">
                                    <span className="text-amber-400 text-xs mt-0.5">⚠</span>
                                    <p className="text-xs text-amber-300">{w}</p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      )}

                      {/* Step 5: Validate Selection */}
                      {executionResult && (
                        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                          <CardHeader className="pb-3">
                            <div className="flex items-center justify-between">
                              <CardTitle className="text-sm flex items-center gap-2">
                                <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-400 text-xs flex items-center justify-center font-bold">5</span>
                                校验选品
                              </CardTitle>
                              <div className="flex items-center gap-2">
                                {!validationResult && (
                                  <>
                                    <Button onClick={handleValidate} disabled={isValidating} size="sm" className="bg-purple-600 hover:bg-purple-500 text-white text-xs h-7">
                                      {isValidating ? "校验中..." : "开始校验"}
                                    </Button>
                                    <Button onClick={handleGoToChecklist} size="sm" variant="outline" className="border-[#2a2d3a] text-slate-400 hover:text-slate-200 text-xs h-7">
                                      跳转检查确认 →
                                    </Button>
                                  </>
                                )}
                                {validationResult && (
                                  <Button onClick={handleGoToChecklist} size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs h-7">
                                    查看最终 Checklist →
                                  </Button>
                                )}
                              </div>
                            </div>
                          </CardHeader>
                          {validationResult && (
                            <CardContent className="pt-0">
                              {/* Summary */}
                              <div className="grid grid-cols-4 gap-3 mb-4">
                                <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10 text-center">
                                  <p className="text-xs text-slate-500">通过</p>
                                  <p className="text-lg font-bold text-emerald-400">{validationResult.summary.passCount}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-red-500/5 border border-red-500/10 text-center">
                                  <p className="text-xs text-slate-500">不通过</p>
                                  <p className="text-lg font-bold text-red-400">{validationResult.summary.failCount}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/10 text-center">
                                  <p className="text-xs text-slate-500">警告</p>
                                  <p className="text-lg font-bold text-amber-400">{validationResult.summary.warningCount}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-purple-500/5 border border-purple-500/10 text-center">
                                  <p className="text-xs text-slate-500">阻断</p>
                                  <p className="text-lg font-bold text-purple-400">{validationResult.summary.blockerCount}</p>
                                </div>
                              </div>
                              {/* Overall verdict */}
                              <div className={`p-3 rounded-lg border text-sm ${
                                validationResult.summary.overallStatus === "pass" ? "bg-emerald-500/5 border-emerald-500/20 text-emerald-400" :
                                validationResult.summary.overallStatus === "conditional_pass" ? "bg-amber-500/5 border-amber-500/20 text-amber-400" :
                                "bg-red-500/5 border-red-500/20 text-red-400"
                              }`}>
                                <span className="font-semibold">
                                  {validationResult.summary.overallStatus === "pass" ? "通过" : validationResult.summary.overallStatus === "conditional_pass" ? "有条件通过" : "阻断"}
                                </span>
                                {" — "}{validationResult.summary.overallVerdict}
                              </div>
                              {/* Blockers */}
                              {validationResult.blockers?.length > 0 && (
                                <div className="mt-3 space-y-2">
                                  <p className="text-xs font-semibold text-red-400">阻断项（必须修复）：</p>
                                  {validationResult.blockers.map((b, i) => (
                                    <div key={i} className="flex items-start gap-2 p-2 rounded bg-red-500/5 border border-red-500/10">
                                      <span className="text-red-400 text-xs mt-0.5">🚫</span>
                                      <div>
                                        <p className="text-xs text-red-300">{b.item}</p>
                                        <p className="text-[10px] text-slate-500 mt-0.5">影响商品: {b.affectedProducts.join(", ")} | 建议: {b.suggestion}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </CardContent>
                          )}
                        </Card>
                      )}
                    </div>
                  </ScrollArea>
                )}
              </TabsContent>


            </Tabs>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
}
