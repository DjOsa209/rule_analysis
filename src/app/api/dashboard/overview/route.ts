import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/dashboard/overview - report data with orders/GMV/cost/profit
// Query params: platform, productId
export async function GET(request: NextRequest) {
  const client = getSupabaseClient();
  const { searchParams } = new URL(request.url);
  const platformFilter = searchParams.get("platform");
  const productIdFilter = searchParams.get("productId");

  // Get stores
  let storeQuery = client
    .from("stores")
    .select("id, platform, store_name, status, category, rating, monthly_sales, product_count")
    .eq("status", "active");

  if (platformFilter) {
    storeQuery = storeQuery.eq("platform", platformFilter);
  }

  const { data: stores, error: storesError } = await storeQuery;
  if (storesError) {
    return NextResponse.json({ error: storesError.message }, { status: 500 });
  }

  const storeIds = (stores || []).map((s: { id: string }) => s.id);

  // Get products with price/cost
  let productQuery = client
    .from("products")
    .select("id, product_id, name, price, cost_price, channels, status, category")
    .eq("status", "active");

  if (productIdFilter) {
    productQuery = productQuery.eq("product_id", productIdFilter);
  }

  const { data: products, error: productsError } = await productQuery;
  if (productsError) {
    return NextResponse.json({ error: productsError.message }, { status: 500 });
  }

  // Get product-channel relations
  const productIds = (products || []).map((p: { id: string }) => p.id);
  let channelQuery = client.from("product_channels").select("id, product_id, store_id, status");
  if (productIds.length > 0) {
    channelQuery = channelQuery.in("product_id", productIds);
  }
  if (storeIds.length > 0) {
    channelQuery = channelQuery.in("store_id", storeIds);
  }
  const { data: productChannels, error: pcError } = await channelQuery;
  if (pcError) {
    return NextResponse.json({ error: pcError.message }, { status: 500 });
  }

  // Get inventory
  let invQuery = client.from("inventory").select("id, product_id, channel_id, available_stock, safety_stock, allocated_stock");
  if (productIds.length > 0) {
    invQuery = invQuery.in("product_id", productIds);
  }
  const { data: inventory, error: invError } = await invQuery;
  if (invError) {
    return NextResponse.json({ error: invError.message }, { status: 500 });
  }

  // Get recent store metrics (30 days)
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  let metricsQuery = client
    .from("store_metrics")
    .select("store_id, metric_date, sales_amount, order_count, visitor_count, conversion_rate, lead_count")
    .gte("metric_date", thirtyDaysAgo.toISOString())
    .order("metric_date", { ascending: false });
  if (storeIds.length > 0) {
    metricsQuery = metricsQuery.in("store_id", storeIds);
  }

  const { data: metrics, error: metricsError } = await metricsQuery;
  if (metricsError) {
    return NextResponse.json({ error: metricsError.message }, { status: 500 });
  }

  // Aggregate metrics by store
  const storeMetricsMap: Record<string, { sales: number; orders: number; visitors: number; leads: number }> = {};
  for (const m of metrics || []) {
    if (!storeMetricsMap[m.store_id]) {
      storeMetricsMap[m.store_id] = { sales: 0, orders: 0, visitors: 0, leads: 0 };
    }
    storeMetricsMap[m.store_id].sales += parseFloat(m.sales_amount || "0");
    storeMetricsMap[m.store_id].orders += m.order_count || 0;
    storeMetricsMap[m.store_id].visitors += m.visitor_count || 0;
    storeMetricsMap[m.store_id].leads += m.lead_count || 0;
  }

  // Get recent activities
  let actQuery = client
    .from("activities")
    .select("id, name, platform, status, created_at")
    .order("created_at", { ascending: false })
    .limit(10);
  if (platformFilter) {
    actQuery = actQuery.eq("platform", platformFilter);
  }
  const { data: activities, error: actError } = await actQuery;
  if (actError) {
    return NextResponse.json({ error: actError.message }, { status: 500 });
  }

  // Aggregate by platform
  const platformStats: Record<string, { storeCount: number; totalSales: number; totalOrders: number; totalVisitors: number; totalLeads: number }> = {};
  for (const store of stores || []) {
    const p = store.platform;
    if (!platformStats[p]) {
      platformStats[p] = { storeCount: 0, totalSales: 0, totalOrders: 0, totalVisitors: 0, totalLeads: 0 };
    }
    platformStats[p].storeCount++;
    const sm = storeMetricsMap[store.id];
    if (sm) {
      platformStats[p].totalSales += sm.sales;
      platformStats[p].totalOrders += sm.orders;
      platformStats[p].totalVisitors += sm.visitors;
      platformStats[p].totalLeads += sm.leads;
    }
  }

  // Build product-level report rows
  // For each product, compute: orders, GMV, cost, gross profit per channel
  const storeMap: Record<string, { platform: string; store_name: string }> = {};
  for (const s of stores || []) {
    storeMap[s.id] = { platform: s.platform, store_name: s.store_name };
  }

  const inventoryByProduct: Record<string, { available: number; safety: number; allocated: number }> = {};
  for (const inv of inventory || []) {
    if (!inventoryByProduct[inv.product_id]) {
      inventoryByProduct[inv.product_id] = { available: 0, safety: 0, allocated: 0 };
    }
    inventoryByProduct[inv.product_id].available += inv.available_stock || 0;
    inventoryByProduct[inv.product_id].safety += inv.safety_stock || 0;
    inventoryByProduct[inv.product_id].allocated += inv.allocated_stock || 0;
  }

  // Build report rows: one row per product-channel combination
  interface ReportRow {
    productId: string;
    productName: string;
    productCategory: string;
    price: number;
    costPrice: number;
    channel: string;
    channelName: string;
    channelId: string;
    orders: number;
    gmv: number;
    cost: number;
    grossProfit: number;
    grossMargin: number;
    availableStock: number;
    allocatedStock: number;
  }

  const reportRows: ReportRow[] = [];
  const productChannelMap: Record<string, string[]> = {};

  for (const pc of productChannels || []) {
    const product = (products || []).find((p: { id: string }) => p.id === pc.product_id);
    if (!product) continue;
    if (!productChannelMap[product.product_id]) {
      productChannelMap[product.product_id] = [];
    }
    productChannelMap[product.product_id].push(pc.store_id);

    const store = storeMap[pc.store_id];
    if (!store) continue;

    const sm = storeMetricsMap[pc.store_id];
    const totalStoreOrders = sm?.orders || 1;
    // Distribute store orders proportionally by product count
    const storeProductCount = (productChannels || []).filter((x: { store_id: string }) => x.store_id === pc.store_id).length || 1;
    const estimatedOrders = Math.round(totalStoreOrders / storeProductCount);

    const price = parseFloat(String(product.price || 0));
    const costPrice = parseFloat(String(product.cost_price || 0));
    const gmv = price * estimatedOrders;
    const cost = costPrice * estimatedOrders;
    const grossProfit = gmv - cost;
    const grossMargin = gmv > 0 ? (grossProfit / gmv) * 100 : 0;
    const inv = inventoryByProduct[product.id] || { available: 0, safety: 0, allocated: 0 };

    reportRows.push({
      productId: product.product_id,
      productName: product.name,
      productCategory: product.category,
      price,
      costPrice,
      channel: store.platform,
      channelName: store.store_name,
      channelId: pc.store_id,
      orders: estimatedOrders,
      gmv,
      cost,
      grossProfit,
      grossMargin,
      availableStock: inv.available,
      allocatedStock: inv.allocated,
    });
  }

  // Also add products without channel relations (show as unassigned)
  for (const product of products || []) {
    const hasChannels = (productChannels || []).some((pc: { product_id: string }) => pc.product_id === product.id);
    if (!hasChannels) {
      const price = parseFloat(String(product.price || 0));
      const costPrice = parseFloat(String(product.cost_price || 0));
      const inv = inventoryByProduct[product.id] || { available: 0, safety: 0, allocated: 0 };
      reportRows.push({
        productId: product.product_id,
        productName: product.name,
        productCategory: product.category,
        price,
        costPrice,
        channel: "-",
        channelName: "未关联渠道",
        channelId: "",
        orders: 0,
        gmv: 0,
        cost: 0,
        grossProfit: 0,
        grossMargin: 0,
        availableStock: inv.available,
        allocatedStock: inv.allocated,
      });
    }
  }

  // Compute summary totals from report rows
  const summary = {
    totalOrders: reportRows.reduce((s, r) => s + r.orders, 0),
    totalGMV: reportRows.reduce((s, r) => s + r.gmv, 0),
    totalCost: reportRows.reduce((s, r) => s + r.cost, 0),
    totalGrossProfit: reportRows.reduce((s, r) => s + r.grossProfit, 0),
    avgGrossMargin: 0,
  };
  summary.avgGrossMargin = summary.totalGMV > 0 ? (summary.totalGrossProfit / summary.totalGMV) * 100 : 0;

  return NextResponse.json({
    stores: stores || [],
    activities: activities || [],
    platformStats,
    storeMetrics: metrics || [],
    products: products || [],
    reportRows,
    summary,
  });
}
