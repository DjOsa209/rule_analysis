import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/products/[id] - get product detail
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const client = getSupabaseClient();

  const { data: product, error } = await client
    .from("products")
    .select("id, product_id, name, image_url, channels, status, category, sku_count, price, cost_price, positive_review_rate, channel_price, metadata, created_at, updated_at")
    .eq("id", id)
    .single();

  if (error || !product) {
    return NextResponse.json({ error: "商品不存在" }, { status: 404 });
  }

  // Fetch channel relations with store info
  const { data: channelRelations } = await client
    .from("product_channels")
    .select("id, product_id, store_id, channel_product_id, status, listed_at, stores(id, platform, store_name, store_id)")
    .eq("product_id", id);

  // Fetch inventory
  const { data: inventoryData } = await client
    .from("inventory")
    .select("id, product_id, channel_id, available_stock, safety_stock, allocated_stock, locked_stock, warehouse, sku_code, updated_at, created_at")
    .eq("product_id", id);

  return NextResponse.json({
    product,
    channelRelations: channelRelations || [],
    inventory: inventoryData || [],
  });
}

// PUT /api/products/[id] - update product
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const client = getSupabaseClient();

  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.name !== undefined) updateData.name = body.name;
  if (body.image_url !== undefined) updateData.image_url = body.image_url;
  if (body.channels !== undefined) updateData.channels = body.channels;
  if (body.status !== undefined) updateData.status = body.status;
  if (body.category !== undefined) updateData.category = body.category;
  if (body.sku_count !== undefined) updateData.sku_count = body.sku_count;
  if (body.price !== undefined) updateData.price = body.price;
  if (body.cost_price !== undefined) updateData.cost_price = body.cost_price;
  if (body.positive_review_rate !== undefined) updateData.positive_review_rate = body.positive_review_rate;
  if (body.channel_price !== undefined) updateData.channel_price = body.channel_price;
  if (body.metadata !== undefined) updateData.metadata = body.metadata;

  const { data, error } = await client
    .from("products")
    .update(updateData)
    .eq("id", id)
    .select("id, product_id, name, image_url, channels, status, category, sku_count, price, cost_price, channel_price, created_at, updated_at");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ product: data?.[0] });
}

// DELETE /api/products/[id] - delete product
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const client = getSupabaseClient();

  const { error } = await client
    .from("products")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
