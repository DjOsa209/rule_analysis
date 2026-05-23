import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

const supabase = getSupabaseClient();

// GET /api/selection-sessions — 列表/搜索
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform");
  const status = searchParams.get("status");
  const sopType = searchParams.get("sopType");
  const search = searchParams.get("search");
  const limit = parseInt(searchParams.get("limit") || "20", 10);
  const offset = parseInt(searchParams.get("offset") || "0", 10);

  let query = supabase
    .from("selection_sessions")
    .select("id, name, platform, sop_type, status, product_count, created_at, updated_at")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (platform) query = query.eq("platform", platform);
  if (status) query = query.eq("status", status);
  if (sopType) query = query.eq("sop_type", sopType);
  if (search) {
    query = query.ilike("name", `%${search}%`);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // 总数
  let countQuery = supabase
    .from("selection_sessions")
    .select("id", { count: "exact", head: true });
  if (platform) countQuery = countQuery.eq("platform", platform);
  if (status) countQuery = countQuery.eq("status", status);
  if (sopType) countQuery = countQuery.eq("sop_type", sopType);
  if (search) {
    countQuery = countQuery.ilike("name", `%${search}%`);
  }

  const { count } = await countQuery;

  return NextResponse.json({ sessions: data, total: count || 0 });
}

// POST /api/selection-sessions — 创建
export async function POST(request: NextRequest) {
  const body = await request.json();
  const {
    name,
    platform,
    sopType = "sales_volume",
    status = "planned",
    rulesText,
    parsedRules,
    supplementInfo,
    candidateProducts,
    tierTables,
    profitSummary,
    sopPlan,
    confirmedProducts,
    executionResult,
    validationResult,
    storeId,
  } = body;

  const { data, error } = await supabase
    .from("selection_sessions")
    .insert({
      name: name || `${platform || "未知平台"}选品 - ${new Date().toLocaleDateString("zh-CN")}`,
      platform: platform || "unknown",
      sop_type: sopType,
      status,
      rules_text: rulesText,
      parsed_rules: parsedRules,
      supplement_info: supplementInfo,
      candidate_products: candidateProducts,
      tier_tables: tierTables,
      profit_summary: profitSummary,
      sop_plan: sopPlan,
      confirmed_products: confirmedProducts,
      execution_result: executionResult,
      validation_result: validationResult,
      store_id: storeId || null,
      product_count: candidateProducts?.length || 0,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ session: data });
}
