import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/stores - list all stores
export async function GET() {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("stores")
    .select("id, platform, store_name, store_id, status, category, rating, monthly_sales, product_count, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ stores: data });
}

// POST /api/stores - create a store
export async function POST(request: NextRequest) {
  const body = await request.json();
  const client = getSupabaseClient();

  const { data, error } = await client
    .from("stores")
    .insert({
      platform: body.platform,
      store_name: body.store_name,
      store_id: body.store_id,
      status: body.status || "active",
      category: body.category || null,
      rating: body.rating || null,
      monthly_sales: body.monthly_sales || 0,
      product_count: body.product_count || 0,
      metadata: body.metadata || null,
    })
    .select("id, platform, store_name, store_id, status, category, rating, monthly_sales, product_count, created_at");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ store: data?.[0] }, { status: 201 });
}
