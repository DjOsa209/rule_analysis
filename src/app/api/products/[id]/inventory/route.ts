import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// PUT /api/products/[id]/inventory - update inventory for a product
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const client = getSupabaseClient();

  // If updating a specific inventory record by id
  if (body.inventoryId) {
    const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.available_stock !== undefined) updateData.available_stock = body.available_stock;
    if (body.safety_stock !== undefined) updateData.safety_stock = body.safety_stock;
    if (body.allocated_stock !== undefined) updateData.allocated_stock = body.allocated_stock;
    if (body.locked_stock !== undefined) updateData.locked_stock = body.locked_stock;
    if (body.warehouse !== undefined) updateData.warehouse = body.warehouse;
    if (body.sku_code !== undefined) updateData.sku_code = body.sku_code;

    const { data, error } = await client
      .from("inventory")
      .update(updateData)
      .eq("id", body.inventoryId)
      .eq("product_id", id)
      .select("id, product_id, channel_id, available_stock, safety_stock, allocated_stock, locked_stock, warehouse, sku_code, updated_at");

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ inventory: data?.[0] });
  }

  // Batch update: set stock for all channels
  if (Array.isArray(body.updates)) {
    const results: unknown[] = [];
    for (const upd of body.updates) {
      const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (upd.available_stock !== undefined) updateData.available_stock = upd.available_stock;
      if (upd.safety_stock !== undefined) updateData.safety_stock = upd.safety_stock;
      if (upd.allocated_stock !== undefined) updateData.allocated_stock = upd.allocated_stock;
      if (upd.locked_stock !== undefined) updateData.locked_stock = upd.locked_stock;
      if (upd.warehouse !== undefined) updateData.warehouse = upd.warehouse;
      if (upd.sku_code !== undefined) updateData.sku_code = upd.sku_code;

      const { data, error } = await client
        .from("inventory")
        .update(updateData)
        .eq("id", upd.id)
        .eq("product_id", id)
        .select("id, product_id, channel_id, available_stock, safety_stock, allocated_stock, locked_stock, warehouse, sku_code, updated_at");

      if (!error && data?.[0]) {
        results.push(data[0]);
      }
    }
    return NextResponse.json({ inventory: results });
  }

  return NextResponse.json({ error: "缺少更新参数" }, { status: 400 });
}
