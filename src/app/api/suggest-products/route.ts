import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";
import { NextRequest } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

export async function POST(request: NextRequest) {
  const { parsedRules, productContext, sopType, recalculate, userInput } = await request.json();

  if (!parsedRules && !recalculate) {
    return new Response(JSON.stringify({ error: "请先解析活动规则" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const client = createLLMClient();

  const sopMode = sopType === "revenue" ? "拉收入" : "拉销量";
  const sopInstruction = sopType === "revenue"
    ? `拉收入选品SOP：
1. 根据选品限制+内部规则（客单价）去商品池拉取x个商品
2. 根据库存、平台历史流量情况、毛利+成本+退货率+复购率
3. （需人工确认）计算出平台流量补贴阶梯表，激励阶梯表
4. 根据表格结果决定选品`
    : `拉销量选品SOP：
1. 根据选品限制+内部选品规则去商品池拉取x个商品
2. 根据库存、平台历史流量情况、毛利+成本+退货率+复购率
3. （需人工确认）计算出平台流量补贴阶梯表，激励阶梯表
4. 根据表格结果决定选品`;

  // Recalculate mode: user has provided input for tier tables
  if (recalculate) {
    const recalcSystemPrompt = `你是一个电商选品计算引擎。用户已经人工输入了阶梯表的数据，你需要根据这些数据重新计算选品结果。

请严格按照以下JSON Schema输出，不要输出任何其他内容：

{
  "summary": "基于人工输入后的选品结论",
  "sopResults": [
    {
      "sopType": "${sopType === "revenue" ? "revenue" : "sales_volume"}",
      "sopTitle": "${sopMode}选品SOP",
      "steps": [
        {
          "step": 1,
          "title": "步骤标题",
          "description": "详细描述",
          "status": "completed",
          "result": "步骤执行结果"
        },
        {
          "step": 3,
          "title": "人工确认阶梯表",
          "description": "运营人员已输入阶梯数据",
          "status": "completed",
          "result": "已完成人工确认"
        }
      ],
      "candidateProducts": [
        {
          "productId": "商品ID",
          "name": "商品名称",
          "score": 综合评分(0-100),
          "metrics": {
            "inventory": 库存数量,
            "margin": 毛利率百分比,
            "cost": 成本金额,
            "returnRate": 退货率百分比,
            "repurchaseRate": 复购率百分比,
            "historicalSales": 历史销量,
            "aov": 客单价,
            "estimatedTraffic": 预估流量曝光PV,
            "estimatedSubsidy": 预估补贴金额(元,流量补贴按曝光PV换算),
            "estimatedIncentive": 预估激励金额(元),
            "estimatedProfit": 预估利润
          },
          "channelFit": ["适配渠道1","适配渠道2"],
          "recommendation": "推荐理由"
        }
      ],
      "tierTables": [
        {
          "name": "阶梯表名称",
          "type": "traffic_subsidy/per_unit_subsidy/tiered_commission/tiered_fixed",
          "tiers": [
            {
              "level": "第一阶梯",
              "condition": "触发条件",
              "value": 数值,
              "unit": "单位(曝光PV/元/件/%/元)"
            }
          ],
          "needsHumanConfirm": false,
          "confirmedBy": "human"
        }
      ],
      "finalSelection": ["选中的商品ID1","选中的商品ID2"],
      "profitSummary": {
        "totalEstimatedProfit": 预估总利润(元),
        "totalTrafficExposure": 预估总曝光PV,
        "totalSubsidyIncome": 预估补贴收入(元,流量补贴按曝光PV换算后的金额),
        "totalIncentiveIncome": 预估激励收入(元),
        "avgMargin": 平均毛利率(%),
        "riskLevel": "low/medium/high"
      }
    }
  ]
}

原则：
1. 使用用户输入的阶梯表数据重新计算每个候选商品的预估利润
2. 预估利润 = 预估销售额 * 毛利率 + 补贴收入 + 激励收入 - 成本
3. 根据新的利润计算重新排序并决定最终选品
4. tierTables的needsHumanConfirm必须设为false，confirmedBy设为"human"
5. 每个候选商品必须包含estimatedTraffic、estimatedSubsidy、estimatedIncentive、estimatedProfit`;

    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: recalcSystemPrompt },
      {
        role: "user",
        content: `用户已输入以下阶梯表数据，请重新计算选品结果：\n\n${JSON.stringify(userInput, null, 2)}`,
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
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`)
              );
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : "重新计算失败";
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ error: errorMessage })}\n\n`)
          );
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

  // Normal suggestion mode
  const systemPrompt = `你是一个电商选品顾问专家。根据已解析的活动规则，按照选品SOP流程给出专业的选品建议和决策支持。

当前选品模式：${sopMode}

${sopInstruction}

请严格按照以下JSON Schema输出，不要输出任何其他内容：

{
  "summary": "一句话总结选品方向",
  "sopResults": [
    {
      "sopType": "${sopType === "revenue" ? "revenue" : "sales_volume"}",
      "sopTitle": "${sopMode}选品SOP",
      "steps": [
        {
          "step": 1,
          "title": "步骤标题",
          "description": "详细描述",
          "status": "pending/in_progress/completed/needs_confirm",
          "result": "步骤执行结果"
        }
      ],
      "candidateProducts": [
        {
          "productId": "商品ID（如有真实ID则使用，否则用SP+序号表示）",
          "name": "商品名称",
          "score": 综合评分(0-100),
          "metrics": {
            "inventory": 库存数量,
            "margin": 毛利率百分比,
            "cost": 成本金额,
            "returnRate": 退货率百分比,
            "repurchaseRate": 复购率百分比,
            "historicalSales": 历史销量,
            "aov": 客单价,
            "estimatedTraffic": 预估流量PV,
            "estimatedSubsidy": 预估补贴金额,
            "estimatedIncentive": 预估激励金额,
            "estimatedProfit": 预估利润
          },
          "channelFit": ["适配渠道1","适配渠道2"],
          "recommendation": "推荐理由"
        }
      ],
      "tierTables": [
        {
          "name": "平台流量补贴阶梯表",
          "type": "traffic_subsidy",
          "tiers": [
            {
              "level": "第一阶梯",
              "condition": "GMV ≥ 10万",
              "value": 曝光PV数量,
              "unit": "曝光PV",
              "placeholder": "请输入曝光PV"
            }
          ],
          "needsHumanConfirm": true
        },
        {
          "name": "单商品补贴",
          "type": "per_unit_subsidy",
          "tiers": [
            {
              "level": "基础补贴",
              "condition": "每卖出1件",
              "value": 每件补贴金额,
              "unit": "元/件",
              "placeholder": "请输入每件补贴金额"
            }
          ],
          "needsHumanConfirm": true
        },
        {
          "name": "阶梯式返佣",
          "type": "tiered_commission",
          "tiers": [
            {
              "level": "第一阶梯",
              "condition": "GMV ≥ 10万",
              "value": 返佣比例百分比,
              "unit": "%",
              "placeholder": "请输入返佣比例"
            }
          ],
          "needsHumanConfirm": true
        },
        {
          "name": "阶梯式固定金额激励",
          "type": "tiered_fixed",
          "tiers": [
            {
              "level": "第一阶梯",
              "condition": "销量 ≥ 500件",
              "value": 固定激励金额,
              "unit": "元",
              "placeholder": "请输入固定激励金额"
            }
          ],
          "needsHumanConfirm": true
        }
      ],
      "finalSelection": ["选中的商品ID1","选中的商品ID2"],
      "profitSummary": {
        "totalEstimatedProfit": 预估总利润(元),
        "totalTrafficExposure": 预估总曝光PV,
        "totalSubsidyIncome": 预估补贴收入(元,流量补贴按曝光PV换算后的金额),
        "totalIncentiveIncome": 预估激励收入(元),
        "avgMargin": 平均毛利率(%),
        "riskLevel": "low/medium/high"
      }
    }
  ],
  "suggestions": [
    {
      "category": "类目名称",
      "priority": "high/medium/low",
      "reason": "推荐理由",
      "skuLimit": 数字或null,
      "keyMetrics": [
        {
          "metric": "指标名",
          "requirement": "要求值",
          "tip": "优化建议"
        }
      ],
      "recommendedTags": ["标签1","标签2"],
      "riskPoints": ["风险点1"]
    }
  ],
  "generalAdvice": [
    "通用选品建议1",
    "通用选品建议2"
  ],
  "avoidList": [
    {
      "type": "排除类型",
      "reason": "排除原因",
      "relatedRule": "关联规则描述"
    }
  ]
}

原则：
1. 必须严格按照${sopMode}选品SOP的四步流程输出
2. candidateProducts必须包含每个候选商品的完整metrics（库存、毛利率、成本、退货率、复购率、预估流量、预估补贴、预估激励、预估利润）
3. ${sopType === "revenue" ? "拉收入模式优先按客单价排序，选择高客单价商品" : "拉销量模式优先按历史销量排序，选择热销商品"}
4. tierTables必须输出流量补贴阶梯表和激励阶梯表，都标记needsHumanConfirm=true
5. 每个阶梯表的tiers至少3个阶梯，每个tier必须有placeholder字段提示用户输入
6. finalSelection是基于SOP分析后的最终推荐商品列表
7. profitSummary包含预估总利润、补贴收入、激励收入、平均毛利率、风险等级
8. 如果有商品池数据，必须使用真实商品数据填充candidateProducts，严禁虚构库存、毛利、成本等指标
9. 使用商品池数据中的 availableStock/netAvailableStock 判断库存是否充足，库存不足的商品应降低排序或排除
10. 使用商品池数据中的 price/costPrice/profit/margin 计算真实毛利和利润，不要自行编造
11. 如果商品池数据缺少退货率/复购率，在对应metrics字段标注"无数据"并提示运营补充，不要编造数值`;

  // Fetch real products from DB for context
  let realProducts = "";
  try {
    const supabase = getSupabaseClient();
    // Query products with both UUID id and auto-generated product_id
    const { data: products } = await supabase
      .from("products")
      .select("id, product_id, name, category, status, channels, price, cost_price, positive_review_rate")
      .eq("status", "active")
      .limit(20);
    if (products && products.length > 0) {
      // inventory.product_id references products.id (UUID), not product_id (SPxxx)
      const productUuids = products.map(p => p.id);
      const { data: inventoryData } = await supabase
        .from("inventory")
        .select("product_id, available_stock, safety_stock, allocated_stock, locked_stock, sku_code, warehouse")
        .in("product_id", productUuids);
      const inventoryMap = new Map<string, NonNullable<typeof inventoryData>>();
      if (inventoryData) {
        for (const inv of inventoryData) {
          const existing = inventoryMap.get(inv.product_id) || [];
          existing.push(inv);
          inventoryMap.set(inv.product_id, existing);
        }
      }
      // Fetch product-channel relations for channel context
      const { data: channelRelations } = await supabase
        .from("product_channels")
        .select("product_id, store_id, status")
        .in("product_id", productUuids);
      const channelMap = new Map<string, NonNullable<typeof channelRelations>>();
      if (channelRelations) {
        for (const cr of channelRelations) {
          const existing = channelMap.get(cr.product_id) || [];
          existing.push(cr);
          channelMap.set(cr.product_id, existing);
        }
      }
      // Fetch store info for channel names
      const storeIds = [...new Set((channelRelations || []).map(cr => cr.store_id))];
      let storeMap = new Map<string, { platform: string; store_name: string }>();
      if (storeIds.length > 0) {
        const { data: storesData } = await supabase
          .from("stores")
          .select("id, platform, store_name")
          .in("id", storeIds);
        if (storesData) {
          for (const s of storesData) {
            storeMap.set(s.id, { platform: s.platform, store_name: s.store_name });
          }
        }
      }
      realProducts = `\n\n当前商品池数据：\n${JSON.stringify(products.map(p => {
        const inv = inventoryMap.get(p.id) || [];
        const crs = channelMap.get(p.id) || [];
        const totalAvailable = inv.reduce((sum: number, i: typeof inv[0]) => sum + i.available_stock, 0);
        const totalAllocated = inv.reduce((sum: number, i: typeof inv[0]) => sum + i.allocated_stock, 0);
        const totalLocked = inv.reduce((sum: number, i: typeof inv[0]) => sum + i.locked_stock, 0);
        const margin = p.cost_price > 0 ? Math.round(((p.price - p.cost_price) / p.price) * 100) : 0;
        const profit = p.price - p.cost_price;
        const channelInfo = crs.map(cr => {
          const store = storeMap.get(cr.store_id);
          return store ? `${store.platform}(${store.store_name})` : cr.store_id;
        });
        return {
          productId: p.product_id,
          name: p.name,
          category: p.category,
          price: p.price,
          costPrice: p.cost_price,
          profit,
          margin,
          availableStock: totalAvailable,
          allocatedStock: totalAllocated,
          lockedStock: totalLocked,
          netAvailableStock: totalAvailable - totalAllocated - totalLocked,
          safetyStock: inv.length > 0 ? inv[0].safety_stock : 0,
          warehouse: inv.length > 0 ? inv[0].warehouse : "",
          channels: channelInfo,
          positiveReviewRate: p.positive_review_rate,
          inventoryDetail: inv.map(i => ({
            warehouse: i.warehouse,
            available: i.available_stock,
            allocated: i.allocated_stock,
            locked: i.locked_stock,
            safety: i.safety_stock,
            sku: i.sku_code,
          })),
        };
      }), null, 2)}`;
    }
  } catch (e) {
    console.error("[Suggest] DB fetch error:", e);
  }

  const contextStr = productContext
    ? `\n\n附加商品上下文：${productContext}`
    : "";

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: `请根据以下已解析的活动规则，按照${sopMode}选品SOP流程给出选品建议：\n\n${JSON.stringify(parsedRules, null, 2)}${realProducts}${contextStr}`,
    },
  ];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const llmStream = client.stream(messages, {
          model: getDeepSeekModel(),
          temperature: 0.3,
        });

        for await (const chunk of llmStream) {
          if (chunk.content) {
            const text = chunk.content.toString();
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`)
            );
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "选品建议生成失败";
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: errorMessage })}\n\n`)
        );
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
