import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";
import { NextRequest } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

/**
 * Agent 4: 选品校验器
 * 职责：基于已确认的选品结果 + 结构化规则，逐项校验选品合规性，生成最终 checklist
 * 输入：parsedRules + confirmedProducts + executionResult
 * 输出：finalChecklist（每项含校验结果/依据/公式/严重程度）+ 阻断项 + 总结
 */

interface ValidationRequest {
  parsedRules: Record<string, unknown>;
  confirmedProducts: Array<Record<string, unknown>>;
  executionResult?: Record<string, unknown>;
  platform?: string;
  storeId?: string;
}

export async function POST(request: NextRequest) {
  const { parsedRules, confirmedProducts, executionResult, platform } = await request.json() as ValidationRequest;

  if (!parsedRules || !confirmedProducts || confirmedProducts.length === 0) {
    return new Response(JSON.stringify({ error: "请先完成选品确认" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const client = createLLMClient();

  // Fetch real product + inventory data for validation
  let realInventoryContext = "";
  try {
    const supabase = getSupabaseClient();
    const { data: products } = await supabase
      .from("products")
      .select("id, product_id, name, category, status, price, cost_price, positive_review_rate")
      .eq("status", "active");

    if (products && products.length > 0) {
      const productUuids = products.map((p: { id: string }) => p.id);
      const { data: inventories } = await supabase
        .from("inventory")
        .select("product_id, available_stock, safety_stock, allocated_stock, locked_stock, warehouse")
        .in("product_id", productUuids);

      const inventoryMap = new Map<string, typeof inventories>();
      if (inventories) {
        for (const inv of inventories) {
          const arr = inventoryMap.get(inv.product_id) || [];
          arr.push(inv);
          inventoryMap.set(inv.product_id, arr);
        }
      }

      realInventoryContext = `\n\n当前真实商品+库存数据（用于校验）：\n${JSON.stringify(products.map((p: { id: string; product_id: string; name: string; category: string; price: number; cost_price: number; positive_review_rate: string | null }) => {
        const inv = inventoryMap.get(p.id) || [];
        const totalAvail = inv.reduce((s: number, i: { available_stock: number }) => s + i.available_stock, 0);
        const totalAlloc = inv.reduce((s: number, i: { allocated_stock: number }) => s + i.allocated_stock, 0);
        return {
          productId: p.product_id, name: p.name, category: p.category,
          price: p.price, costPrice: p.cost_price,
          positiveReviewRate: parseFloat(p.positive_review_rate || "0"),
          margin: p.cost_price > 0 ? Math.round(((p.price - p.cost_price) / p.price) * 100) : 0,
          availableStock: totalAvail, allocatedStock: totalAlloc,
          netAvailable: totalAvail - totalAlloc,
        };
      }), null, 2)}`;
    }
  } catch { /* ignore */ }

  const systemPrompt = `你是一个电商平台选品校验专家。你的职责是逐项校验已确认的选品方案是否符合活动规则要求。

校验维度：
1. **准入校验**：销量、好评率、DSR评分等准入条件是否满足。好评率校验标准：好评率≥98%为优秀，95%-98%为合格，90%-95%为警告（warning），<90%为不合格（fail/block）。如商品池数据中positiveReviewRate为0或缺失，标注为manual并提示"好评率数据缺失，需人工确认"
2. **价格校验**：活动价是否低于近30天最低价，折扣力度是否达标
3. **库存校验**：可用库存是否满足活动最低库存要求，库存充足率
4. **类目限制校验**：各类目SKU数量是否超限
5. **排他规则校验**：商品是否违反排他规则（如已参加品牌日）
6. **物料校验**：商品主图/详情是否符合平台要求
7. **敏感词校验**：商品名称/详情是否含违禁词
8. **利润校验**：选品毛利率是否低于内部要求，是否有亏损SKU
9. **渠道分配校验**：各渠道分配库存是否合理
10. **合规性校验**：是否违反广告法等法律法规

输出格式要求（严格JSON）：
{
  "finalChecklist": [
    {
      "id": "v-1",
      "category": "准入校验|价格校验|库存校验|类目限制校验|排他规则校验|物料校验|敏感词校验|利润校验|渠道分配校验|合规性校验",
      "item": "校验项描述",
      "status": "pass|fail|warning|manual",
      "severity": "block|major|minor|info",
      "basis": "判定依据（引用具体规则条文）",
      "calculationFormula": "计算公式/逻辑",
      "checkResult": "校验结果描述（含具体数值）",
      "sourceRef": {
        "quote": "原文引用片段",
        "sourceType": "text|document|image|url",
        "sectionTitle": "章节标题"
      },
      "affectedProducts": ["SP2605238877"],
      "suggestion": "修复建议（fail/warning时必填）"
    }
  ],
  "blockers": [
    {
      "item": "阻断项描述",
      "severity": "block",
      "affectedProducts": ["SP2605238877"],
      "suggestion": "必须修复后才能上线"
    }
  ],
  "summary": {
    "totalChecks": 10,
    "passCount": 6,
    "failCount": 2,
    "warningCount": 1,
    "manualCount": 1,
    "blockerCount": 2,
    "overallStatus": "pass|conditional_pass|blocked",
    "overallVerdict": "总结性结论：是否可以上线，需要先修复哪些问题"
  }
}

status含义：pass=通过, fail=不通过, warning=警告, manual=需人工确认
severity含义：block=阻断(必须修复), major=严重, minor=轻微, info=提示

重要：
1. 每条校验必须给出具体的判定依据和计算公式
2. fail/warning项必须给出修复建议
3. blocker项必须标注affectedProducts
4. 使用真实库存/价格数据计算，严禁虚构
5. 缺少数据时标注"无数据"，不要编造`;

  const userPrompt = `请对以下选品方案进行逐项校验：

## 结构化规则
${JSON.stringify(parsedRules, null, 2)}

## 已确认选品
${JSON.stringify(confirmedProducts, null, 2)}

## 选品执行结果
${executionResult ? JSON.stringify(executionResult, null, 2) : "无"}

## 平台
${platform || "未指定"}
${realInventoryContext}

请逐项校验并输出JSON结果。`;

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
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
      } catch (err) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: String(err) })}\n\n`));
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
