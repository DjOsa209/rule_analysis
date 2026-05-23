import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/products - list all products with their channel info and inventory
export async function GET() {
  const client = getSupabaseClient();

  const { data: products, error } = await client
    .from("products")
    .select("id, product_id, name, image_url, channels, status, category, sku_count, price, cost_price, positive_review_rate, channel_price, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Fetch inventory for all products
  const { data: inventoryData } = await client
    .from("inventory")
    .select("id, product_id, channel_id, available_stock, safety_stock, allocated_stock, locked_stock, warehouse, sku_code, updated_at");

  // Fetch product-channel relations
  const { data: channelRelations } = await client
    .from("product_channels")
    .select("id, product_id, store_id, channel_product_id, status, listed_at");

  // Merge data
  const inventoryMap = new Map<string, typeof inventoryData>();
  inventoryData?.forEach((inv) => {
    const list = inventoryMap.get(inv.product_id) || [];
    list.push(inv);
    inventoryMap.set(inv.product_id, list);
  });

  const channelMap = new Map<string, typeof channelRelations>();
  channelRelations?.forEach((ch) => {
    const list = channelMap.get(ch.product_id) || [];
    list.push(ch);
    channelMap.set(ch.product_id, list);
  });

  const result = (products || []).map((p) => ({
    ...p,
    inventory: inventoryMap.get(p.id) || [],
    channelRelations: channelMap.get(p.id) || [],
  }));

  return NextResponse.json({ products: result });
}

// POST /api/products - create a new product
export async function POST(request: NextRequest) {
  const body = await request.json();
  const client = getSupabaseClient();

  // Auto-generate product_id: SP + timestamp + random
  const now = new Date();
  const dateStr = now.getFullYear().toString().slice(2) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  const productId = `SP${dateStr}${random}`;

  const { data, error } = await client
    .from("products")
    .insert({
      product_id: productId,
      name: body.name,
      image_url: body.image_url || null,
      channels: body.channels || [],
      status: body.status || "active",
      category: body.category || null,
      sku_count: body.sku_count || 0,
      price: body.price || "0",
      cost_price: body.cost_price || "0",
      positive_review_rate: body.positive_review_rate || "0",
      channel_price: body.channel_price || {},
      metadata: body.metadata || null,
    })
    .select("id, product_id, name, image_url, channels, status, category, sku_count, price, cost_price, positive_review_rate, channel_price, created_at");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const product = data?.[0];
  if (!product) {
    return NextResponse.json({ error: "创建失败" }, { status: 500 });
  }

  // Create product-channel relations if channels are provided
  if (Array.isArray(body.channelStoreIds) && body.channelStoreIds.length > 0) {
    const channelInserts = body.channelStoreIds.map((storeId: string) => ({
      product_id: product.id,
      store_id: storeId,
      status: "active",
      listed_at: new Date().toISOString(),
    }));

    const { error: chError } = await client
      .from("product_channels")
      .insert(channelInserts);

    if (chError) {
      console.error("Channel relation insert error:", chError.message);
    }

    // Create inventory records for each channel
    const inventoryInserts = body.channelStoreIds.map((storeId: string) => ({
      product_id: product.id,
      available_stock: body.initialStock || 0,
      safety_stock: body.safetyStock || 0,
      allocated_stock: 0,
      locked_stock: 0,
      warehouse: body.warehouse || "默认仓",
    }));

    const { error: invError } = await client
      .from("inventory")
      .insert(inventoryInserts);

    if (invError) {
      console.error("Inventory insert error:", invError.message);
    }
  }

  return NextResponse.json({ product }, { status: 201 });
}
