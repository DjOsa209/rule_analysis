import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextRequest, NextResponse } from "next/server";

// GET /api/dashboard/visualization - chart data for visualization dashboard
// Query params: platform, days (default 14)
export async function GET(request: NextRequest) {
  const client = getSupabaseClient();
  const { searchParams } = new URL(request.url);
  const platformFilter = searchParams.get("platform");
  const days = parseInt(searchParams.get("days") || "14", 10);

  // Get active stores
  let storeQuery = client
    .from("stores")
    .select("id, platform, store_name")
    .eq("status", "active");
  if (platformFilter) {
    storeQuery = storeQuery.eq("platform", platformFilter);
  }
  const { data: stores, error: storesError } = await storeQuery;
  if (storesError) {
    return NextResponse.json({ error: storesError.message }, { status: 500 });
  }

  const storeMap: Record<string, { platform: string; store_name: string }> = {};
  const storeIds: string[] = [];
  for (const s of stores || []) {
    storeMap[s.id] = { platform: s.platform, store_name: s.store_name };
    storeIds.push(s.id);
  }

  // Get products
  let productQuery = client
    .from("products")
    .select("id, product_id, name, price, cost_price, channels")
    .eq("status", "active");
  const { data: products, error: productsError } = await productQuery;
  if (productsError) {
    return NextResponse.json({ error: productsError.message }, { status: 500 });
  }

  const productMap: Record<string, { product_id: string; name: string; price: number; cost_price: number; channels: string[] }> = {};
  const productIds: string[] = [];
  for (const p of products || []) {
    productMap[p.id] = {
      product_id: p.product_id,
      name: p.name,
      price: parseFloat(p.price || "0"),
      cost_price: parseFloat(p.cost_price || "0"),
      channels: p.channels || [],
    };
    productIds.push(p.id);
  }

  // Get product-channel relations
  let channelQuery = client.from("product_channels").select("id, product_id, store_id, status");
  if (productIds.length > 0) {
    channelQuery = channelQuery.in("product_id", productIds);
  }
  const { data: productChannels, error: pcError } = await channelQuery;
  if (pcError) {
    return NextResponse.json({ error: pcError.message }, { status: 500 });
  }

  // Build product-store lookup
  const productStoreMap: Record<string, string[]> = {};
  for (const pc of productChannels || []) {
    if (!productStoreMap[pc.product_id]) {
      productStoreMap[pc.product_id] = [];
    }
    productStoreMap[pc.product_id].push(pc.store_id);
  }

  // Get store metrics for N days
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  let metricsQuery = client
    .from("store_metrics")
    .select("store_id, metric_date, sales_amount, order_count, visitor_count, conversion_rate")
    .gte("metric_date", startDate.toISOString())
    .order("metric_date", { ascending: true });
  if (storeIds.length > 0) {
    metricsQuery = metricsQuery.in("store_id", storeIds);
  }

  const { data: metrics, error: metricsError } = await metricsQuery;
  if (metricsError) {
    return NextResponse.json({ error: metricsError.message }, { status: 500 });
  }

  // Get activity metrics for more detailed data
  let actMetricsQuery = client
    .from("activity_metrics")
    .select("activity_id, gmv, total_discount, inventory_sufficiency_rate")
    .order("activity_id");
  const { data: actMetrics, error: actMetricsError } = await actMetricsQuery;

  // ---- Build chart data ----

  // 1. Daily total sales
  const dailySalesMap: Record<string, { date: string; sales: number; orders: number; cost: number; netIncome: number }> = {};
  for (const m of metrics || []) {
    const dateStr = new Date(m.metric_date).toISOString().split("T")[0];
    if (!dailySalesMap[dateStr]) {
      dailySalesMap[dateStr] = { date: dateStr, sales: 0, orders: 0, cost: 0, netIncome: 0 };
    }
    const salesAmt = parseFloat(m.sales_amount || "0");
    dailySalesMap[dateStr].sales += salesAmt;
    dailySalesMap[dateStr].orders += m.order_count || 0;

    // Estimate cost: use average cost ratio from products sold on this store's platform
    const storeInfo = storeMap[m.store_id];
    if (storeInfo) {
      const platformProducts = (products || []).filter(
        (p: { channels: string[] }) => p.channels && p.channels.includes(storeInfo.platform)
      );
      let totalCostRatio = 0;
      let count = 0;
      for (const pp of platformProducts) {
        const price = parseFloat(pp.price || "0");
        const cost = parseFloat(pp.cost_price || "0");
        if (price > 0) {
          totalCostRatio += cost / price;
          count++;
        }
      }
      const avgCostRatio = count > 0 ? totalCostRatio / count : 0.6;
      dailySalesMap[dateStr].cost += salesAmt * avgCostRatio;
    }
  }

  // Calculate net income
  const dailySales = Object.values(dailySalesMap).map((d) => ({
    ...d,
    netIncome: d.sales - d.cost,
  }));

  // 2. Channel sales aggregation
  const channelSalesMap: Record<string, { platform: string; sales: number; orders: number; cost: number; netIncome: number }> = {};
  for (const m of metrics || []) {
    const storeInfo = storeMap[m.store_id];
    if (!storeInfo) continue;
    const platform = storeInfo.platform;
    if (!channelSalesMap[platform]) {
      channelSalesMap[platform] = { platform, sales: 0, orders: 0, cost: 0, netIncome: 0 };
    }
    const salesAmt = parseFloat(m.sales_amount || "0");
    channelSalesMap[platform].sales += salesAmt;
    channelSalesMap[platform].orders += m.order_count || 0;

    // Cost estimation
    const platformProducts = (products || []).filter(
      (p: { channels: string[] }) => p.channels && p.channels.includes(platform)
    );
    let totalCostRatio = 0;
    let count = 0;
    for (const pp of platformProducts) {
      const price = parseFloat(pp.price || "0");
      const cost = parseFloat(pp.cost_price || "0");
      if (price > 0) {
        totalCostRatio += cost / price;
        count++;
      }
    }
    const avgCostRatio = count > 0 ? totalCostRatio / count : 0.6;
    channelSalesMap[platform].cost += salesAmt * avgCostRatio;
  }

  const channelSales = Object.values(channelSalesMap).map((c) => ({
    ...c,
    netIncome: c.sales - c.cost,
  }));

  // Calculate proportions
  const totalSalesAll = channelSales.reduce((sum, c) => sum + c.sales, 0);
  const totalNetAll = channelSales.reduce((sum, c) => sum + c.netIncome, 0);
  const channelSalesWithProportion = channelSales.map((c) => ({
    ...c,
    salesProportion: totalSalesAll > 0 ? (c.sales / totalSalesAll) * 100 : 0,
    netIncomeProportion: totalNetAll > 0 ? (c.netIncome / totalNetAll) * 100 : 0,
  }));

  // 3. Top product sales - estimate from store metrics + product-channel distribution
  // Since we don't have per-product sales, we estimate based on product price, channels, and store metrics
  const productSalesEstimates: Array<{
    product_id: string;
    name: string;
    sales: number;
    cost: number;
    netIncome: number;
    orders: number;
  }> = [];

  for (const p of products || []) {
    const pInfo = productMap[p.id];
    if (!pInfo || pInfo.price <= 0) continue;

    // Get stores this product is sold on
    const pStoreIds = productStoreMap[p.id] || [];
    let productSales = 0;
    let productOrders = 0;

    for (const sid of pStoreIds) {
      // Sum metrics for this store
      for (const m of metrics || []) {
        if (m.store_id === sid) {
          productSales += parseFloat(m.sales_amount || "0") / (storeIds.length > 0 ? Math.max(1, pStoreIds.length) : 1);
          productOrders += Math.round((m.order_count || 0) / Math.max(1, pStoreIds.length));
        }
      }
    }

    // If product has no channel relations, give it a proportional estimate
    if (pStoreIds.length === 0 && (products || []).length > 0) {
      const totalMetricsSales = (metrics || []).reduce(
        (sum: number, m: { sales_amount: string }) => sum + parseFloat(m.sales_amount || "0"),
        0
      );
      productSales = totalMetricsSales / (products || []).length;
      productOrders = Math.round(
        (metrics || []).reduce((sum: number, m: { order_count: number }) => sum + (m.order_count || 0), 0) /
          (products || []).length
      );
    }

    const costRatio = pInfo.price > 0 ? pInfo.cost_price / pInfo.price : 0.6;
    const estCost = productSales * costRatio;

    productSalesEstimates.push({
      product_id: pInfo.product_id,
      name: pInfo.name,
      sales: Math.round(productSales * 100) / 100,
      cost: Math.round(estCost * 100) / 100,
      netIncome: Math.round((productSales - estCost) * 100) / 100,
      orders: productOrders,
    });
  }

  // Sort by sales desc, take top 10
  const topProductSales = productSalesEstimates
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 10);

  // Sort by net income desc, take top 10
  const topProductNetIncome = productSalesEstimates
    .sort((a, b) => b.netIncome - a.netIncome)
    .slice(0, 10);

  // 4. Daily net income by channel (for stacked area chart)
  const dailyChannelData: Record<string, Record<string, number>> = {};
  for (const m of metrics || []) {
    const dateStr = new Date(m.metric_date).toISOString().split("T")[0];
    const storeInfo = storeMap[m.store_id];
    if (!storeInfo) continue;
    if (!dailyChannelData[dateStr]) {
      dailyChannelData[dateStr] = {};
    }
    if (!dailyChannelData[dateStr][storeInfo.platform]) {
      dailyChannelData[dateStr][storeInfo.platform] = 0;
    }
    const salesAmt = parseFloat(m.sales_amount || "0");

    // Get cost ratio for this platform
    const platformProducts = (products || []).filter(
      (p: { channels: string[] }) => p.channels && p.channels.includes(storeInfo.platform)
    );
    let totalCostRatio = 0;
    let count = 0;
    for (const pp of platformProducts) {
      const price = parseFloat(pp.price || "0");
      const cost = parseFloat(pp.cost_price || "0");
      if (price > 0) {
        totalCostRatio += cost / price;
        count++;
      }
    }
    const avgCostRatio = count > 0 ? totalCostRatio / count : 0.6;
    dailyChannelData[dateStr][storeInfo.platform] += salesAmt * (1 - avgCostRatio);
  }

  const dailyChannelNetIncome = Object.entries(dailyChannelData).map(([date, channels]) => ({
    date,
    ...Object.fromEntries(
      Object.entries(channels).map(([platform, net]) => [platform, Math.round(net * 100) / 100])
    ),
  }));

  // Platform color mapping
  const platformColors: Record<string, string> = {
    tmall: "#ef4444",
    jd: "#dc2626",
    pdd: "#f43f5e",
    meituan: "#eab308",
  };

  // Platform label mapping
  const platformLabels: Record<string, string> = {
    tmall: "天猫",
    jd: "京东",
    pdd: "拼多多",
    meituan: "美团",
  };

  return NextResponse.json({
    dailySales,
    channelSales: channelSalesWithProportion,
    topProductSales,
    topProductNetIncome,
    dailyChannelNetIncome,
    platformColors,
    platformLabels,
    summary: {
      totalSales: dailySales.reduce((s, d) => s + d.sales, 0),
      totalCost: dailySales.reduce((s, d) => s + d.cost, 0),
      totalNetIncome: dailySales.reduce((s, d) => s + d.netIncome, 0),
      totalOrders: dailySales.reduce((s, d) => s + d.orders, 0),
    },
  });
}
