import { NextRequest } from "next/server";
import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";
import { detectUrlSource, fetchDocumentContent } from "@/lib/fetch-document";

interface ParseRulesRequest {
  rules?: string;
  platform?: string;
  storeId?: string;
  documentUrl?: string;
  documentType?: string;
  customCookies?: string;
  imageUrls?: string[];
  imageData?: string[];
  fileContent?: string;
  fileName?: string;
}

// Build prompt for LLM
function buildParsePrompt(ruleText: string, platform: string): string {
  return `你是一位电商运营规则分析专家，专门为珠宝品牌解析各大平台大促活动规则。

请分析以下活动规则文本，输出结构化JSON。平台: ${platform}

【重要】原文引用要求：每条解析出的规则都必须包含 sourceRef 字段，结构如下：
{
  "quote": "原文中对应的原始文字片段（保持原文措辞）",
  "sourceType": "text 或 document 或 image 或 url",
  "sourceId": "来源标识（文档URL/文件名/图片URL，文本输入时为null）",
  "pageNumber": 页码数字（仅多页文档适用，否则null）,
  "paragraphIndex": 段落序号（从1开始，尽量定位到段落）,
  "charRange": [起始字符位置, 结束字符位置]（尽量标注在原文中的字符区间）,
  "sectionTitle": "所属章节/标题（如文档中有明确章节）"
}
同时保留 sourceQuote 字段作为简略引用（取 sourceRef.quote 的值）。

输出格式要求：
{
  "platform": "平台名",
  "eventName": "活动名",
  "platformRules": {
    "subsidy": {
      "type": "补贴类型",
      "calcLogic": "补贴计算逻辑原文",
      "pendingItems": ["待定项"],
      "tiers": [
        {"threshold": "触发条件", "value": "补贴值", "unit": "曝光PV", "sourceQuote": "原文片段", "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}
      ],
      "sourceQuote": "补贴相关原文片段",
      "sourceRef": {"quote": "补贴相关原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
    },
    "incentive": {
      "amount": "激励准确数字",
      "condition": "触发条件",
      "types": [
        {
          "type": "per_unit_subsidy",
          "typeName": "单商品补贴",
          "description": "卖多少补多少",
          "tiers": [{"threshold": "条件", "value": "每件补贴金额", "unit": "元/件", "sourceQuote": "原文片段", "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}],
          "sourceQuote": "激励相关原文片段",
          "sourceRef": {"quote": "激励相关原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
        },
        {
          "type": "tiered_commission",
          "typeName": "阶梯式返佣",
          "description": "按GMV阶梯返佣比例",
          "tiers": [{"threshold": "GMV区间", "value": "返佣比例", "unit": "%", "sourceQuote": "原文片段", "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}],
          "sourceQuote": "返佣相关原文片段",
          "sourceRef": {"quote": "返佣相关原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
        },
        {
          "type": "tiered_fixed",
          "typeName": "阶梯式固定金额激励",
          "description": "按销量阶梯发放固定金额",
          "tiers": [{"threshold": "销量区间", "value": "激励金额", "unit": "元", "sourceQuote": "原文片段", "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}],
          "sourceQuote": "激励相关原文片段",
          "sourceRef": {"quote": "激励相关原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
        }
      ],
      "sourceQuote": "激励政策原文片段",
      "sourceRef": {"quote": "激励政策原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
    },
    "traffic": {
      "estimatedPV": "预估流量PV数字",
      "source": "流量来源",
      "period": "流量周期",
      "sourceQuote": "流量相关原文片段",
      "sourceRef": {"quote": "流量相关原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
    },
    "selectionLimits": {
      "skuCount": {"limit": 数字, "category": "类目"},
      "priceRange": {"min": "最低活动价", "max": "最高活动价"},
      "allowedCategories": ["允许品类"],
      "forbiddenCategories": ["禁止品类"],
      "sourceQuote": "选品限制原文片段",
      "sourceRef": {"quote": "选品限制原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
    },
    "productRequirements": {
      "description": {"required": true, "details": "商品说明要求"},
      "images": {"required": true, "details": "图片要求", "specs": ["规格1","规格2"]},
      "otherRequirements": [{"type": "类型", "detail": "要求详情", "required": true, "sourceQuote": "原文片段", "sourceRef": {"quote": "原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}],
      "sourceQuote": "商品要求原文片段",
      "sourceRef": {"quote": "商品要求原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 50], "sectionTitle": null}
    }
  },
  "internalRules": {
    "target": {"type": "sales_volume 或 revenue", "value": "目标值"},
    "sortRule": {"primary": "售价或成本或毛利或历史销量或客单价", "direction": "desc或asc"},
    "targetCustomerPrice": "目标客单价",
    "notes": "运营补充说明"
  },
  "categories": [
    {
      "name": "分类名",
      "rules": [
        {"field": "字段名", "operator": "操作符", "value": "值", "unit": "单位", "description": "描述", "sourceQuote": "该条规则对应的原文片段", "sourceRef": {"quote": "该条规则对应的原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}
      ]
    }
  ],
  "checklist": [
    {"id": "CL001", "item": "检查项", "category": "商品准入/价格策略/库存要求/类目限制/排他规则", "status": "pending", "description": "详细说明", "basis": "判定依据(引用具体规则条款或数据来源)", "calculationFormula": "计算公式(如: 实际销量 ≥ 100件; 折扣率 = 活动价/近30天最低价 × 10)", "sourceQuote": "检查项对应的原文片段", "sourceRef": {"quote": "检查项对应的原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}
  ],
  "riskPoints": [
    {"level": "high/medium/low", "title": "风险标题", "description": "风险描述", "impact": "影响", "suggestion": "建议", "basis": "风险判定依据(为何判定为该等级风险)", "calculationFormula": "风险相关计算公式(如: 亏损金额 = 成本价 - 活动价; 亏损率 = 亏损金额/成本价 × 100%)", "sourceQuote": "风险点对应的原文片段", "sourceRef": {"quote": "风险点对应的原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}
  ],
  "humanConfirmItems": [
    {"id": "HC001", "title": "需确认标题", "description": "确认说明", "options": ["选项1", "选项2"], "category": "补贴/激励/选品/价格", "basis": "需要人工确认的依据(为什么无法自动判定)", "calculationFormula": "相关计算公式(如: 活动利润 = 活动价 - 成本价 + 补贴; 毛利率 = 毛利/售价 × 100%)", "sourceQuote": "需确认项对应的原文片段", "sourceRef": {"quote": "需确认项对应的原文片段", "sourceType": "text", "sourceId": null, "pageNumber": null, "paragraphIndex": 1, "charRange": [0, 20], "sectionTitle": null}}
  ]
}

规则文本：
${ruleText}

请严格按照以上JSON格式输出，不要输出其他内容。如果某项信息规则中未提及，对应值设为null。每条规则都必须包含sourceQuote字段和sourceRef字段，sourceRef提供精确的原文引用信息（quote原文片段、sourceType来源类型、sourceId来源标识、pageNumber页码、paragraphIndex段落序号、charRange字符区间、sectionTitle章节标题），确保可精确追溯规则来源。每条checklist、riskPoints、humanConfirmItems都必须包含basis（判定依据）和calculationFormula（相关计算公式），确保每条建议有理有据、可追溯计算过程。`;
}

export async function POST(request: NextRequest) {
  const body: ParseRulesRequest = await request.json();
  const {
    rules,
    platform = "tmall",
    documentUrl,
    imageUrls,
    fileContent,
    fileName,
    documentType,
    customCookies,
  } = body;

  // 1. Collect all rule text from different sources
  let combinedRules = "";

  // Text input
  if (rules && rules.trim()) {
    combinedRules += rules.trim() + "\n\n";
  }

  // File content (base64 decoded text from uploaded file)
  if (fileContent && fileContent.trim()) {
    combinedRules += `[文件: ${fileName || "上传文件"}]\n${fileContent.trim()}\n\n`;
  }

  // Document URL - fetch content
  if (documentUrl && documentUrl.trim()) {
    const { text: urlContent, sourceLabel } = await fetchDocumentContent(
      documentUrl.trim(),
      documentType,
      customCookies
    );
    if (urlContent && urlContent.trim()) {
      combinedRules += `[${sourceLabel}: ${documentUrl.trim()}]\n${urlContent.trim()}\n\n`;
    } else {
      const source = detectUrlSource(documentUrl.trim());
      let guidance = "";
      if (source.type === "feishu") {
        guidance = "飞书文档获取失败，请确保文档已设置为「互联网可访问」，或直接复制文档内容到文本框中";
      } else if (source.type === "wecom") {
        guidance = "企微文档获取失败，请确保文档已设置为「外部可访问」，或直接复制文档内容到文本框中";
      } else if (source.type === "collab") {
        guidance = "协作文档获取失败，请确保页面已公开访问，或直接复制文档内容到文本框中";
      } else {
        guidance = "文档内容获取失败，请检查链接是否可公开访问，或直接复制内容到文本框中";
      }
      combinedRules += `[${sourceLabel}: ${documentUrl.trim()} — ${guidance}]\n\n`;
    }
  }

  if (!combinedRules.trim()) {
    return new Response(JSON.stringify({ error: "请输入规则文本、上传文档或提供文档链接" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // 2. Build messages for LLM
  const prompt = buildParsePrompt(combinedRules, platform);
  const llmClient = createLLMClient();

  // Check if we have image URLs for multimodal input
  const hasImages = imageUrls && imageUrls.length > 0 && imageUrls.some((url) => url.trim());

  type ContentPart = {
    type: "text" | "image_url";
    text?: string;
    image_url?: { url: string; detail?: "high" | "low" };
  };

  type Message = {
    role: "system" | "user" | "assistant";
    content: string | ContentPart[];
  };

  const messages: Message[] = [];

  if (hasImages) {
    // Multimodal message with text + images
    const contentParts: ContentPart[] = [
      { type: "text", text: prompt },
    ];

    for (const imgUrl of imageUrls!) {
      if (imgUrl.trim()) {
        contentParts.push({
          type: "image_url",
          image_url: { url: imgUrl.trim(), detail: "high" },
        });
      }
    }

    messages.push({ role: "user", content: contentParts });
  } else {
    // Text-only message
    messages.push({ role: "user", content: prompt });
  }

  // 3. Stream LLM response
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const llmStream = llmClient.stream(messages, {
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
        console.error("LLM stream error:", error);
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ error: "规则解析失败，请重试" })}\n\n`
          )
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
