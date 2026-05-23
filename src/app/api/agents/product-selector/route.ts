import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";
import { NextRequest } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

/**
 * Agent 3: 选品决策器
 * 职责：基于已解析的结构化规则 + 商品池数据，分两阶段执行选品
 * 
 * 阶段1 (plan): 生成SOP规划 + 候选商品列表 + 阶梯表（不含 finalSelection）
 * 阶段2 (execute): 用户确认勾选商品后，基于确认结果生成最终选品执行方案
 * 阶段3 (recalculate): 用户输入阶梯表数据后重新计算
 * 
 * 不负责：规则解析（Agent 1）、合规检测（Agent 2）
 */

interface ProductSelectorRequest {
  parsedRules?: Record<string, unknown>;
  productContext?: string;
  sopType?: "sales_volume" | "revenue";
  /** 模式: plan=规划阶段, execute=执行阶段, recalculate=重算 */
  mode?: "plan" | "execute" | "recalculate";
  recalculate?: boolean; // 兼容旧参数
  userInput?: Record<string, unknown>;
  internalRules?: Record<string, unknown>;
  /** 执行阶段：用户确认的商品ID列表 */
  confirmedProductIds?: string[];
  /** 执行阶段：用户确认的SOP类型 */
  confirmedSopType?: "sales_volume" | "revenue";
}

export async function POST(request: NextRequest) {
  const body = await request.json() as ProductSelectorRequest;
  const { parsedRules, productContext, sopType = "sales_volume", mode, confirmedProductIds, confirmedSopType, internalRules } = body;
  // 兼容旧参数: recalculate=true 等同于 mode=recalculate
  const effectiveMode = mode || (body.recalculate ? "recalculate" : "plan");
  const recalculate = body.recalculate;
  const userInput = body.userInput;

  if (!parsedRules && effectiveMode !== "recalculate" && effectiveMode !== "execute") {
    return new Response(JSON.stringify({ error: "请先解析活动规则" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (effectiveMode === "execute" && (!confirmedProductIds || confirmedProductIds.length === 0)) {
    return new Response(JSON.stringify({ error: "请至少选择一个商品" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const client = createLLMClient();

  const sopMode = (effectiveMode === "execute" ? confirmedSopType : sopType) === "revenue" ? "拉收入" : "拉销量";

  // ========== 阶段2: 执行阶段 — 用户已确认商品，生成最终选品方案 ==========
  if (effectiveMode === "execute") {
    const executeSopType = confirmedSopType || sopType;
    const executeSopMode = executeSopType === "revenue" ? "拉收入" : "拉销量";

    // Fetch confirmed products real data
    let confirmedProductsData = "";
    try {
      const supabase = getSupabaseClient();
      const { data: products } = await supabase
        .from("products")
        .select("id, product_id, name, category, status, price, cost_price, positive_review_rate, channels")
        .in("product_id", confirmedProductIds || []);
      
      if (products && products.length > 0) {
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
        // Fetch channel info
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
        confirmedProductsData = JSON.stringify(products.map(p => {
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
            positiveReviewRate: p.positive_review_rate,
            profit,
            margin,
            availableStock: totalAvailable,
            allocatedStock: totalAllocated,
            lockedStock: totalLocked,
            netAvailableStock: totalAvailable - totalAllocated - totalLocked,
            channels: channelInfo,
            inventoryDetail: inv.map(i => ({
              warehouse: i.warehouse,
              available: i.available_stock,
              allocated: i.allocated_stock,
              locked: i.locked_stock,
              safety: i.safety_stock,
              sku: i.sku_code,
            })),
          };
        }), null, 2);
      }
    } catch (e) {
      console.error("[Agent 3] Execute DB fetch error:", e);
    }

    const executeSystemPrompt = `你是一个电商选品执行引擎（Agent: 选品决策器-执行阶段）。用户已经从候选商品中勾选确认了要参加活动的商品，你需要基于确认的商品列表和真实数据，生成最终的选品执行方案。

当前选品模式：${executeSopMode}

请严格按照以下JSON Schema输出，不要输出任何其他内容：

{
  "sopType": "${executeSopType}",
  "confirmedProducts": [
    {
      "productId": "商品ID",
      "name": "商品名称",
      "confirmedMetrics": {
        "availableStock": 可用库存数量,
        "positiveReviewRate": 好评率(百分比),
        "unitProfit": 单件利润(售价-成本),
        "margin": 毛利率百分比,
        "estimatedTraffic": 预估流量曝光PV,
        "estimatedConversionRate": 预估转化率(百分比,基于历史数据和活动强度推算),
        "estimatedSales": 预估销量(取整,=预估曝光PV×转化率),
        "estimatedRevenue": 预估活动收入(售价×预估销量),
        "estimatedProfit": 预估总利润,
        "estimatedSubsidy": 预估补贴收入(元,流量补贴按曝光PV换算后的金额),
        "estimatedIncentive": 预估激励收入(元)
      },
      "channelAssignments": [
        { "channel": "平台名", "storeId": "店铺ID或名称" }
      ],
      "riskNotes": ["风险提示1"]
    }
  ],
  "profitSummary": {
    "totalEstimatedProfit": 所有商品预估总利润(元),
    "totalTrafficExposure": 所有商品预估总曝光PV,
    "totalEstimatedSales": 所有商品预估总销量(件),
    "avgConversionRate": 所有商品平均预估转化率(%),
    "totalSubsidyIncome": 所有商品预估补贴收入(元,流量补贴按曝光PV换算后的金额),
    "totalIncentiveIncome": 所有商品预估激励收入(元),
    "avgMargin": 平均毛利率(%),
    "riskLevel": "low/medium/high"
  },
  "warnings": ["执行警告1","执行警告2"]
}

原则：
1. 必须使用用户确认的商品数据，不可增减商品
2. confirmedMetrics 必须基于真实库存和价格数据计算，严禁编造
3. availableStock 使用 netAvailableStock（可用库存-已分配-锁定）
4. unitProfit = price - costPrice，margin = (price - costPrice) / price * 100
5. estimatedRevenue 基于历史销量和活动流量预估
6. estimatedProfit = estimatedRevenue * margin/100 + estimatedSubsidy + estimatedIncentive
7. channelAssignments 基于商品已关联的渠道数据分配
8. riskNotes 标注每个商品的风险（如库存不足、毛利过低、退货率高等）
9. profitSummary.riskLevel 根据整体利润和风险综合判定
10. warnings 列出执行过程中的关键警告（如库存低于安全线、毛利低于10%等）
11. 预估销量计算逻辑：estimatedSales = estimatedTraffic × conversionRate，转化率参考：珠宝类目大促1-3%/日常0.5-1.5%，需标注转化率来源（历史数据/行业均值/人工预估）
12. 如无历史转化率数据，标注"转化率无数据，建议人工补充"，不编造具体数字
13. 利润计算必须包含转化率风险提示：如转化率偏离预期±0.5%，利润波动约±X元
14. positiveReviewRate使用商品池真实好评率数据，好评率低于90%的商品必须在riskNotes中标注"好评率过低风险"
15. 好评率影响转化率预估：好评率≥98%转化率可上浮10%，好评率<95%转化率下调15%`;

    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: executeSystemPrompt },
      {
        role: "user",
        content: `用户已确认以下商品参加活动：\n\n确认商品ID列表: ${JSON.stringify(confirmedProductIds)}\n\n确认商品真实数据：\n${confirmedProductsData}\n\n活动规则：\n${JSON.stringify(parsedRules, null, 2)}\n\n请生成最终选品执行方案。`,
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
          const errorMessage = error instanceof Error ? error.message : "选品执行方案生成失败";
          console.error("[Agent 3] Execute stream error:", error);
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

  // ========== 阶段3: 重算阶段 — 用户输入阶梯表数据后重新计算 ==========
  if (effectiveMode === "recalculate") {
    const recalcSystemPrompt = `你是一个电商选品计算引擎（Agent: 选品决策器-重算模式）。用户已经人工输入了阶梯表的数据，你需要根据这些数据重新计算选品结果。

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
            "positiveReviewRate": 好评率百分比(来自商品池真实数据),
            "historicalSales": 历史销量,
            "aov": 客单价,
            "estimatedTraffic": 预估流量曝光PV,
            "estimatedConversionRate": 预估转化率(百分比,基于历史数据和活动强度推算,参考:珠宝行业1-3%,大促期间2-5%),
            "estimatedSales": 预估销量(取整,=预估曝光PV×转化率),
            "estimatedSubsidy": 预估补贴金额(元,流量补贴按曝光PV换算),
            "estimatedIncentive": 预估激励金额(元),
            "estimatedProfit": 预估利润
          },
          "channelFit": ["适配渠道1","适配渠道2"],
          "recommendation": "推荐理由",
          "selectionReason": "推荐选入此商品的核心理由（一句简短描述）",
          "riskFlags": ["风险标记1"]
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
        "totalEstimatedSales": 预估总销量(件),
        "avgConversionRate": 平均预估转化率(%),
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
5. 每个候选商品必须包含estimatedTraffic、estimatedSubsidy、estimatedIncentive、estimatedProfit、estimatedSales、conversionRate
6. 每个候选商品必须包含selectionReason（推荐选入理由）和riskFlags（风险标记）
7. estimatedSales = estimatedTraffic × conversionRate，转化率参考：珠宝类目大促1-3%/日常0.5-1.5%
8. 如无历史转化率数据，conversionRate标注为-1并备注"转化率无数据，建议人工补充"
9. 利润波动提示：标注转化率偏离预期±0.5%时利润波动范围`;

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
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`));
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : "重新计算失败";
          console.error("[Agent 3] Recalc stream error:", error);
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

  // ========== 阶段1: 规划阶段 — SOP规划 + 候选商品生成（不含 finalSelection） ==========
  
  const sopInstruction = sopType === "revenue"
    ? `拉收入选品SOP：
1. 根据选品限制+内部规则（客单价）去商品池筛选符合条件的商品
2. 对每个候选商品评估：库存充足性、平台历史流量情况、毛利+成本+退货率+复购率
3. 生成阶梯表（流量补贴/激励等），标注需人工确认的部分
4. 输出候选商品排序和推荐理由（注意：不直接生成finalSelection，需用户确认后执行）`
    : `拉销量选品SOP：
1. 根据选品限制+内部选品规则去商品池筛选符合条件的商品
2. 对每个候选商品评估：库存充足性、平台历史流量情况、毛利+成本+退货率+复购率
3. 生成阶梯表（流量补贴/激励等），标注需人工确认的部分
4. 输出候选商品排序和推荐理由（注意：不直接生成finalSelection，需用户确认后执行）`;

  const systemPrompt = `你是一个电商选品规划专家（Agent: 选品决策器-规划阶段）。根据已解析的活动规则和商品池数据，按照选品SOP流程输出候选商品列表和阶梯表。

重要：你只负责规划阶段，输出候选商品列表供用户选择确认。不要输出 finalSelection 字段。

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
          "productId": "商品ID（使用真实商品ID）",
          "name": "商品名称",
          "score": 综合评分(0-100),
          "metrics": {
            "inventory": 库存数量,
            "margin": 毛利率百分比,
            "cost": 成本金额,
            "returnRate": 退货率百分比,
            "repurchaseRate": 复购率百分比,
            "positiveReviewRate": 好评率百分比(来自商品池真实数据),
            "historicalSales": 历史销量,
            "aov": 客单价,
            "estimatedTraffic": 预估流量PV,
            "estimatedSubsidy": 预估补贴金额,
            "estimatedIncentive": 预估激励金额,
            "estimatedProfit": 预估利润
          },
          "channelFit": ["适配渠道1","适配渠道2"],
          "recommendation": "推荐理由",
          "selectionReason": "推荐选入此商品的核心理由（一句简短描述）",
          "riskFlags": ["风险标记1","风险标记2"]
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
      "profitSummary": {
        "totalEstimatedProfit": 预估总利润(元),
        "totalEstimatedSales": 预估总销量(件),
        "totalTrafficExposure": 预估总曝光PV,
        "totalConversionRate": 综合预估转化率(%),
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
1. 必须严格按照${sopMode}选品SOP的流程输出
2. candidateProducts必须包含每个候选商品的完整metrics（库存、毛利率、成本、退货率、复购率、预估流量、预估补贴、预估激励、预估利润）
3. 每个候选商品必须包含selectionReason（一句简短描述推荐选入理由）和riskFlags（风险标记数组）
4. ${sopType === "revenue" ? "拉收入模式优先按客单价排序，选择高客单价商品" : "拉销量模式优先按历史销量排序，选择热销商品"}
5. tierTables必须输出流量补贴阶梯表和激励阶梯表，都标记needsHumanConfirm=true
6. 每个阶梯表的tiers至少3个阶梯，每个tier必须有placeholder字段提示用户输入
7. profitSummary包含预估总利润、补贴收入、激励收入、平均毛利率、风险等级
8. 如果有商品池数据，必须使用真实商品数据填充candidateProducts，严禁虚构库存、毛利、成本等指标
9. 使用商品池数据中的 availableStock/netAvailableStock 判断库存是否充足，库存不足的商品应降低排序或标注风险
10. 使用商品池数据中的 price/costPrice/profit/margin 计算真实毛利和利润，不要自行编造
11. 如果商品池数据缺少退货率/复购率，在对应metrics字段标注0并在riskFlags中提示"缺少退货率数据"/"缺少复购率数据"
12. 使用商品池数据中的positiveReviewRate填充好评率，如缺少标注0并在riskFlags中提示"缺少好评率数据"
13. 好评率低于95%的商品应降低评分排序，低于90%的应在riskFlags中标注"好评率过低"
14. 不要输出finalSelection字段！候选商品列表由用户确认后，在执行阶段生成最终方案`;

  // Fetch real products from DB for context
  let realProducts = "";
  try {
    const supabase = getSupabaseClient();
    const { data: products } = await supabase
      .from("products")
      .select("id, product_id, name, category, status, channels, price, cost_price, positive_review_rate")
      .eq("status", "active")
      .limit(20);
    if (products && products.length > 0) {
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
          positiveReviewRate: p.positive_review_rate,
          profit,
          margin,
          availableStock: totalAvailable,
          allocatedStock: totalAllocated,
          lockedStock: totalLocked,
          netAvailableStock: totalAvailable - totalAllocated - totalLocked,
          safetyStock: inv.length > 0 ? inv[0].safety_stock : 0,
          warehouse: inv.length > 0 ? inv[0].warehouse : "",
          channels: channelInfo,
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
    console.error("[Agent 3] DB fetch error:", e);
  }

  const contextStr = productContext ? `\n\n附加商品上下文：${productContext}` : "";

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: `请根据以下已解析的活动规则，按照${sopMode}选品SOP流程给出候选商品列表：\n\n${JSON.stringify(parsedRules, null, 2)}${realProducts}${contextStr}`,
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
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`));
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "选品规划生成失败";
        console.error("[Agent 3] Plan stream error:", error);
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
