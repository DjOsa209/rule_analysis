export function detectUrlSource(url: string): { type: string; label: string } {
  const lower = url.toLowerCase();
  if (
    lower.includes("feishu.cn") ||
    lower.includes("larksuite.com") ||
    lower.includes("lark.cn")
  ) {
    return { type: "feishu", label: "飞书文档" };
  }
  if (
    lower.includes("weixin.qq.com") ||
    lower.includes("work.weixin.qq.com") ||
    lower.includes("doc.weixin.qq.com") ||
    lower.includes("kdocs.cn") ||
    lower.includes("wps.cn")
  ) {
    return { type: "wecom", label: "企微文档" };
  }
  if (
    lower.includes("yuque.com") ||
    lower.includes("notion.so") ||
    lower.includes("notion.site")
  ) {
    return { type: "collab", label: "协作文档" };
  }
  if (
    lower.endsWith(".pdf") ||
    lower.endsWith(".doc") ||
    lower.endsWith(".docx") ||
    lower.endsWith(".xls") ||
    lower.endsWith(".xlsx") ||
    lower.endsWith(".ppt") ||
    lower.endsWith(".pptx") ||
    lower.endsWith(".csv")
  ) {
    return { type: "file", label: "文件文档" };
  }
  return { type: "webpage", label: "网页" };
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchDocumentContent(
  url: string,
  docType?: string,
  cookies?: string
): Promise<{ text: string; sourceLabel: string }> {
  const source = docType
  ? {
      type: docType,
      label:
        docType === "feishu"
          ? "飞书文档"
          : docType === "wecom"
            ? "企微文档"
            : "网页",
    }
  : detectUrlSource(url);

  const headers: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
  };

  if (cookies?.trim()) {
    headers.Cookie = cookies.trim();
    if (source.type === "feishu") {
      headers.Referer = "https://bytedance.larkoffice.com/";
    }
    if (source.type === "wecom") {
      headers.Referer = "https://doc.weixin.qq.com/";
    }
  }

  try {
    const resp = await fetch(url, { headers });
    const contentType = resp.headers.get("content-type") || "";
    const body = await resp.text();

    if (contentType.includes("text/html")) {
      const text = stripHtml(body);
      if (text.length > 50) {
        return { text: text.slice(0, 50000), sourceLabel: source.label };
      }
    }

    if (body.trim()) {
      return { text: body.slice(0, 50000), sourceLabel: source.label };
    }
  } catch (error) {
    console.error("[fetchDocument] error:", error);
  }

  return { text: "", sourceLabel: source.label };
}
