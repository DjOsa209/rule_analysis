import { getSupabaseClient } from "@/storage/database/supabase-client";
import { NextResponse } from "next/server";

// POST /api/seed-data - initialize demo data
export async function POST() {
  const client = getSupabaseClient();

  // Seed stores (channels)
  const stores = [
    { platform: "tmall", store_name: "璀璨珠宝旗舰店", store_id: "tm_cui2024", category: "diamond", rating: "4.90", monthly_sales: 2580, product_count: 156 },
    { platform: "tmall", store_name: "黄金世家天猫店", store_id: "tm_hj2024", category: "gold", rating: "4.85", monthly_sales: 4120, product_count: 230 },
    { platform: "jd", store_name: "璀璨珠宝京东店", store_id: "jd_cui2024", category: "diamond", rating: "4.88", monthly_sales: 1860, product_count: 98 },
    { platform: "jd", store_name: "臻选银饰京东店", store_id: "jd_zx2024", category: "silver", rating: "4.75", monthly_sales: 3200, product_count: 180 },
    { platform: "pdd", store_name: "璀璨珠宝拼多多店", store_id: "pdd_cui2024", category: "diamond", rating: "4.92", monthly_sales: 5600, product_count: 85 },
    { platform: "meituan", store_name: "璀璨珠宝体验店", store_id: "mt_cui2024", category: "diamond", rating: "4.80", monthly_sales: 320, product_count: 45 },
  ];

  const insertedStores: { id: string; platform: string; store_name: string }[] = [];

  for (const s of stores) {
    const { data, error } = await client
      .from("stores")
      .upsert(s, { onConflict: "platform,store_id" })
      .select("id, platform, store_name");
    if (error) {
      console.error("Store insert error:", error.message);
      continue;
    }
    if (data?.[0]) {
      insertedStores.push(data[0]);
    }
  }

  // Seed store metrics (last 14 days)
  const now = new Date();
  for (const store of insertedStores) {
    for (let i = 13; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);

      const baseSales = store.platform === "pdd" ? 15000 : store.platform === "tmall" ? 25000 : store.platform === "jd" ? 18000 : 8000;
      const variance = 0.7 + Math.random() * 0.6;
      const salesAmount = (baseSales * variance).toFixed(2);
      const orderCount = Math.floor((parseFloat(salesAmount) / (200 + Math.random() * 300)));
      const visitors = Math.floor(orderCount / (0.02 + Math.random() * 0.03));
      const convRate = (orderCount / Math.max(visitors, 1)).toFixed(4);
      const refundRate = (0.01 + Math.random() * 0.04).toFixed(4);
      const avgOrderVal = (parseFloat(salesAmount) / Math.max(orderCount, 1)).toFixed(2);
      const leadCount = Math.floor(visitors * (0.03 + Math.random() * 0.05));
      const leadConvRate = (0.1 + Math.random() * 0.2).toFixed(4);

      await client.from("store_metrics").insert({
        store_id: store.id,
        metric_date: date.toISOString(),
        sales_amount: salesAmount,
        order_count: orderCount,
        visitor_count: visitors,
        conversion_rate: convRate,
        refund_rate: refundRate,
        avg_order_value: avgOrderVal,
        lead_count: leadCount,
        lead_conversion_rate: leadConvRate,
      });
    }
  }

  // Seed demo products
  const tmallStore = insertedStores.find((s) => s.store_name === "璀璨珠宝旗舰店");
  const jdStore = insertedStores.find((s) => s.store_name === "璀璨珠宝京东店");
  const pddStore = insertedStores.find((s) => s.store_name === "璀璨珠宝拼多多店");
  const goldStore = insertedStores.find((s) => s.store_name === "黄金世家天猫店");

  const demoProducts = [
    { product_id: "SP240515001", name: "18K金钻石项链-星辰系列", category: "diamond", status: "active", sku_count: 3, channels: ["tmall", "jd"] },
    { product_id: "SP240515002", name: "足金转运珠手链-福运系列", category: "gold", status: "active", sku_count: 5, channels: ["tmall", "pdd"] },
    { product_id: "SP240515003", name: "925银珍珠耳钉-月光系列", category: "silver", status: "active", sku_count: 2, channels: ["jd"] },
    { product_id: "SP240515004", name: "翡翠A货吊坠-如意系列", category: "jade", status: "active", sku_count: 1, channels: ["tmall"] },
    { product_id: "SP240515005", name: "钻石订婚戒指-永恒系列", category: "diamond", status: "inactive", sku_count: 4, channels: ["tmall", "jd", "pdd"] },
  ];

  let productsCreated = 0;

  for (const prod of demoProducts) {
    const { data: prodData, error: prodError } = await client
      .from("products")
      .upsert({
        product_id: prod.product_id,
        name: prod.name,
        category: prod.category,
        status: prod.status,
        sku_count: prod.sku_count,
        channels: prod.channels,
      }, { onConflict: "product_id" })
      .select("id, product_id");

    if (prodError || !prodData?.[0]) {
      console.error("Product insert error:", prodError?.message);
      continue;
    }

    productsCreated++;
    const productId = prodData[0].id;

    // Create channel relations
    const channelStoreMap: Record<string, string | undefined> = {
      tmall: tmallStore?.id,
      jd: jdStore?.id,
      pdd: pddStore?.id,
      gold: goldStore?.id,
    };

    for (const ch of prod.channels) {
      const storeId = channelStoreMap[ch];
      if (!storeId) continue;

      await client.from("product_channels").upsert({
        product_id: productId,
        store_id: storeId,
        status: prod.status === "active" ? "active" : "inactive",
        listed_at: new Date().toISOString(),
      }, { onConflict: "product_id,store_id" });
    }

    // Create inventory records
    const stockBase = prod.category === "diamond" ? 120 : prod.category === "gold" ? 500 : 300;
    const stock = Math.floor(stockBase * (0.8 + Math.random() * 0.4));

    await client.from("inventory").insert({
      product_id: productId,
      available_stock: stock,
      safety_stock: Math.floor(stock * 0.2),
      allocated_stock: Math.floor(stock * 0.3),
      locked_stock: Math.floor(stock * 0.05),
      warehouse: "上海总仓",
      sku_code: `${prod.product_id}-S`,
    });
  }

  return NextResponse.json({
    message: "示例数据初始化完成",
    storesCreated: insertedStores.length,
    productsCreated,
  });
}
