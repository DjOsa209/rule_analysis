import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";
import { NextRequest } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

/**
 * Agent 2: 合规检测器
 * 职责：基于已解析的结构化规则，生成检查清单、风险点、人工确认项
 * 每条输出必须包含：判定依据(basis) + 计算公式(calculationFormula) + 原文引用(sourceQuote)
 * 不负责：规则解析（由 Agent 1 处理）、选品建议（由 Agent 3 处理）
 */

interface ComplianceCheckRequest {
  parsedRules: Record<string, unknown>;
  platform?: string;
  storeId?: string;
  productContext?: string;
}

export async function POST(request: NextRequest) {
  const { parsedRules, platform, productContext } = await request.json() as ComplianceCheckRequest;

  if (!parsedRules) {
    return new Response(JSON.stringify({ error: "请先解析活动规则" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const client = createLLMClient();

  // Fetch real product data for context-aware checking
  let realProductContext = "";
  try {
    const supabase = getSupabaseClient();
    const { data: products } = await supabase
      .from("products")
      .select("product_id, name, category, status, price, cost_price")
      .eq("status", "active")
      .limit(20);
    if (products && products.length > 0) {
      realProductContext = `\n\n当前在售商品数据（用于合规检测）：\n${JSON.stringify(products.map(p => ({
        productId: p.product_id,
        name: p.name,
        category: p.category,
        price: p.price,
        costPrice: p.cost_price,
        margin: p.cost_price > 0 ? Math.round(((p.price - p.cost_price) / p.price) * 100) : 0,
      })), null, 2)}`;
    }
  } catch {
    // ignore DB errors
  }

  const contextStr = productContext ? `\n\n附加上下文：${productContext}` : "";

  const systemPrompt = `你是一位电商合规检测专家（Agent: 合规检测器），专门为珠宝品牌检测活动规则的合规风险。

你的唯一职责是基于已解析的结构化规则，生成：
1. 检查清单（checklist）
2. 风险点（riskPoints）
3. 人工确认项（humanConfirmItems）

【核心要求】每条输出必须包含：
- basis: 判定依据 — 引用具体规则条款或数据来源，说明为何做出此判定
- calculationFormula: 计算公式 — 给出可验证的数学公式或逻辑判断式，如：
  * 库存检查: 可用库存 ≥ 安全库存 × 1.5
  * 价格检查: 活动价 ≤ 近30天最低价 × 0.7 (折扣率 ≤ 7折)
  * 毛利检查: 毛利率 = (售价 - 成本价) / 售价 × 100%
  * 亏损预警: 亏损金额 = 成本价 - 活动价; 亏损率 = 亏损金额/成本价 × 100%
  * 补贴收益: 活动利润 = 活动价 - 成本价 + 补贴; 净利润 = 活动利润 × 销量 - 固定成本
- sourceQuote: 原文引用 — 该检测项对应的规则原文片段
- sourceRef: 结构化原文引用 — 包含 quote(原文片段)、sourceType(来源类型)、sourceId(来源标识)、pageNumber(页码)、paragraphIndex(段落序号)、charRange([起始,结束]字符区间)、sectionTitle(章节标题)

请严格按照以下JSON Schema输出，不要输出任何其他内容：

{
  "checklist": [
    {
      "id": "CL001",
      "item": "检查项名称",
      "category": "internal_config/risk_detection/material/other",
      "status": "pending",
      "description": "详细说明",
      "basis": "判定依据(引用具体规则条款或数据来源)",
      "calculationFormula": "可验证的计算公式(如: 实际销量 ≥ 100件; 折扣率 = 活动价/近30天最低价 × 10)",
      "sourceQuote": "检查项对应的原文片段",
      "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null},
      "autoCheckable": true/false,
      "notes": "补充说明"
    }
  ],
  "riskPoints": [
    {
      "level": "high/medium/low",
      "type": "sensitive_word/loss_warning/legal/compliance/operational/financial/competitive",
      "title": "风险标题",
      "description": "风险描述",
      "impact": "影响范围和程度",
      "suggestion": "应对建议",
      "basis": "风险判定依据(为何判定为该等级风险，引用规则条款)",
      "calculationFormula": "风险相关计算公式(如: 亏损金额 = 成本价 - 活动价; 违规概率 = 影响商品数/总商品数)",
      "sourceQuote": "风险点对应的原文片段",
      "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null},
      "sensitiveWords": ["敏感词1","敏感词2"],
      "detectedIn": ["商品名","商品详情","宣传物料"],
      "lossAmount": 0,
      "lossThreshold": 0,
      "regulation": "相关法规"
    }
  ],
  "humanConfirmItems": [
    {
      "id": "HC001",
      "title": "需确认标题",
      "description": "确认说明",
      "options": ["选项1", "选项2"],
      "category": "补贴/激励/选品/价格/库存",
      "priority": "high/medium/low",
      "basis": "需要人工确认的依据(为什么无法自动判定)",
      "calculationFormula": "相关计算公式(如: 活动利润 = 活动价 - 成本价 + 补贴; 毛利率 = 毛利/售价 × 100%)",
      "sourceQuote": "需确认项对应的原文片段",
      "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null},
      "defaultAnswer": "默认建议"
    }
  ],
  "summary": {
    "totalChecks": 数字,
    "highRisks": 数字,
    "mediumRisks": 数字,
    "lowRisks": 数字,
    "pendingConfirms": 数字,
    "complianceScore": 数字(0-100)
  }
}

检测原则：
1. 检查清单要覆盖：商品准入条件、价格策略、库存要求、类目限制、排他规则、物料准备
2. 风险检测要覆盖：敏感词(商品名/详情/宣传物料)、亏损预警(成本价>活动价)、法律法规(广告法/消费者权益)、合规风险
3. 人工确认项聚焦于：规则中模糊/待定的部分、需要运营决策的关键参数
4. basis必须引用具体的规则条款原文或数据来源，不能笼统描述
5. calculationFormula必须给出可验证的数学公式或逻辑判断式
6. sourceQuote必须准确引用原文片段
7. sourceRef必须提供精确的原文定位信息（来源类型、来源标识、页码、段落、字符区间、章节），确保可精确追溯`;

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: `请对以下已解析的活动规则进行合规检测，生成检查清单、风险点和人工确认项：\n\n${JSON.stringify(parsedRules, null, 2)}${realProductContext}${contextStr}`,
    },
  ];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const llmStream = client.stream(messages, {
          model: getDeepSeekModel(),
          temperature: 0.2,
        });

        for await (const chunk of llmStream) {
          if (chunk.content) {
            const text = chunk.content.toString();
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`));
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "合规检测失败";
        console.error("[Agent 2] LLM stream error:", error);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: errorMessage })}\n\n`));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
