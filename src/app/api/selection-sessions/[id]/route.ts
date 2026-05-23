import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";

const supabase = getSupabaseClient();

// GET /api/selection-sessions/[id] — 详情
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { data, error } = await supabase
    .from("selection_sessions")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }

  return NextResponse.json({ session: data });
}

// PUT /api/selection-sessions/[id] — 更新
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();

  const updateFields: Record<string, unknown> = { updated_at: new Date().toISOString() };

  const allowedFields = [
    "name", "status", "parsedRules", "supplementInfo",
    "candidateProducts", "tierTables", "profitSummary", "sopPlan",
    "confirmedProducts", "executionResult", "validationResult",
  ];

  const fieldMap: Record<string, string> = {
    parsedRules: "parsed_rules",
    supplementInfo: "supplement_info",
    candidateProducts: "candidate_products",
    tierTables: "tier_tables",
    profitSummary: "profit_summary",
    sopPlan: "sop_plan",
    confirmedProducts: "confirmed_products",
    executionResult: "execution_result",
    validationResult: "validation_result",
  };

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      const dbField = fieldMap[field] || field;
      updateFields[dbField] = body[field];
    }
  }

  if (body.candidateProducts !== undefined) {
    updateFields.product_count = body.candidateProducts?.length || 0;
  }

  const { data, error } = await supabase
    .from("selection_sessions")
    .update(updateFields)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ session: data });
}

// DELETE /api/selection-sessions/[id] — 删除
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { error } = await supabase
    .from("selection_sessions")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
