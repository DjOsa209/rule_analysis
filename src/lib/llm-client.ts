import { config } from "dotenv";

config();

export interface LLMStreamOptions {
  model?: string;
  temperature?: number;
}

type ContentPart = {
  type: "text" | "image_url";
  text?: string;
  image_url?: { url: string; detail?: string };
};

export type LLMMessage = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};

interface DeepSeekStreamChunk {
  choices?: Array<{
    delta?: { content?: string };
  }>;
}

function loadEnv(): void {
  if (process.env.DEEPSEEK_API_KEY) {
    return;
  }
  try {
    require("dotenv").config();
  } catch {
    // dotenv optional
  }
}

export function getDeepSeekModel(): string {
  loadEnv();
  return process.env.DEEPSEEK_MODEL || "deepseek-chat";
}

function getApiKey(): string {
  loadEnv();
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    throw new Error("DEEPSEEK_API_KEY 未配置，请在 .env 文件中设置");
  }
  return key;
}

function getBaseUrl(): string {
  loadEnv();
  return (process.env.DEEPSEEK_API_BASE || "https://api.deepseek.com").replace(/\/$/, "");
}

function normalizeMessages(messages: LLMMessage[]): Array<{ role: string; content: string }> {
  return messages.map((msg) => {
    if (typeof msg.content === "string") {
      return { role: msg.role, content: msg.content };
    }

    const parts: string[] = [];
    for (const part of msg.content) {
      if (part.type === "text" && part.text) {
        parts.push(part.text);
      } else if (part.type === "image_url" && part.image_url?.url) {
        parts.push(`[图片链接: ${part.image_url.url}]`);
      }
    }
    return { role: msg.role, content: parts.join("\n") };
  });
}

export class DeepSeekClient {
  async *stream(
    messages: LLMMessage[],
    options?: LLMStreamOptions
  ): AsyncGenerator<{ content: string }, void, unknown> {
    const response = await fetch(`${getBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getApiKey()}`,
      },
      body: JSON.stringify({
        model: options?.model || getDeepSeekModel(),
        messages: normalizeMessages(messages),
        temperature: options?.temperature ?? 0.3,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`DeepSeek API 错误 (${response.status}): ${errorText}`);
    }

    if (!response.body) {
      throw new Error("DeepSeek API 未返回流式响应");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) {
          continue;
        }
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") {
          return;
        }

        try {
          const parsed = JSON.parse(payload) as DeepSeekStreamChunk;
          const content = parsed.choices?.[0]?.delta?.content;
          if (content) {
            yield { content };
          }
        } catch {
          // ignore malformed chunks
        }
      }
    }
  }
}

export function createLLMClient(): DeepSeekClient {
  return new DeepSeekClient();
}
