import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/stores/[id]/metrics - get store metrics
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const client = getSupabaseClient();

  // Get store info
  const { data: store, error: storeError } = await client
    .from("stores")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (storeError) {
    return NextResponse.json({ error: storeError.message }, { status: 500 });
  }
  if (!store) {
    return NextResponse.json({ error: "店铺不存在" }, { status: 404 });
  }

  // Get metrics for the store (last 30 days)
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const { data: metrics, error: metricsError } = await client
    .from("store_metrics")
    .select("*")
    .eq("store_id", id)
    .gte("metric_date", thirtyDaysAgo.toISOString())
    .order("metric_date", { ascending: false });

  if (metricsError) {
    return NextResponse.json({ error: metricsError.message }, { status: 500 });
  }

  // Get activities for this store
  const { data: activities, error: actError } = await client
    .from("activities")
    .select("id, name, platform, status, created_at, start_date, end_date")
    .eq("store_id", id)
    .order("created_at", { ascending: false });

  if (actError) {
    return NextResponse.json({ error: actError.message }, { status: 500 });
  }

  return NextResponse.json({
    store,
    metrics: metrics || [],
    activities: activities || [],
  });
}
