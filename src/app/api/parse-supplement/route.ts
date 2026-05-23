import { NextRequest } from "next/server";
import { createLLMClient, getDeepSeekModel } from "@/lib/llm-client";

interface CategoryItem {
  field: string;
  operator: string;
  value: string;
  unit: string;
  description: string;
}

interface Category {
  name: string;
  rules: CategoryItem[];
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as {
      supplementText: string;
      categories: Category[];
      humanConfirms?: { field: string; reason: string; defaultAnswer?: string }[];
    };

    const { supplementText, categories, humanConfirms } = body;

    if (!supplementText?.trim()) {
      return Response.json({ error: "请输入补充信息" }, { status: 400 });
    }

    const client = createLLMClient();

    // Build field list for LLM reference
    const fieldList: string[] = [];
    (categories || []).forEach((cat: Category, catIdx: number) => {
      (cat.rules || []).forEach((rule: CategoryItem, ruleIdx: number) => {
        fieldList.push(`categories[${catIdx}].rules[${ruleIdx}] — 字段: ${rule.field}, 条件: ${rule.operator}, 当前值: ${rule.value}${rule.unit ? rule.unit : ""}, 说明: ${rule.description}`);
      });
    });

    (humanConfirms || []).forEach((hc: { field: string; reason: string; defaultAnswer?: string }, i: number) => {
      fieldList.push(`humanConfirms[${i}] — 字段: ${hc.field}, 原因: ${hc.reason}${hc.defaultAnswer ? `, 建议值: ${hc.defaultAnswer}` : ""}`);
    });

    const systemPrompt = `你是一个电商规则补充信息解析助手。用户会提供一段补充信息文本，你需要根据文本内容，将信息填充到对应的规则字段中。

规则字段列表：
${fieldList.join("\n")}

请输出JSON格式：
{
  "fillMap": {
    "categories[0].rules[2]": "新值",
    "humanConfirms[0]": "用户回答",
    ...
  },
  "analysis": "对补充信息的简要分析说明"
}

注意事项：
1. 只填充有明确对应关系的字段，无法确定的不要填充
2. fillMap 的 key 必须严格使用上面列表中的索引格式
3. 值要精确提取，不要添加多余文字
4. 如果补充信息中有新的规则或信息无法对应到现有字段，放在 analysis 中说明`;

    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      { role: "user", content: `请解析以下补充信息并填充到对应字段：\n\n${supplementText}` },
    ];

    const stream = client.stream(messages, {
      model: getDeepSeekModel(),
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        let fullContent = "";
        try {
          for await (const chunk of stream) {
            if (chunk.content) {
              const text = chunk.content.toString();
              fullContent += text;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`));
            }
          }
          // Try to parse and validate
          try {
            const cleaned = fullContent.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
            const parsed = JSON.parse(cleaned);
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ parsed })}\n\n`));
          } catch {
            // If parsing fails, just send raw content
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : "解析失败";
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: errorMsg })}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Transfer-Encoding": "chunked",
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "补充信息解析失败";
    return Response.json({ error: msg }, { status: 500 });
  }
}
