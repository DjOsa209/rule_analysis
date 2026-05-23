"use client";

import { useEffect, useState } from "react";
import { SidebarLayout } from "@/components/sidebar-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface StoreInfo {
  id: string;
  platform: string;
  store_name: string;
  status: string;
  category: string;
  rating: string;
  monthly_sales: number;
  product_count: number;
}

interface StoreMetric {
  id: string;
  store_id: string;
  metric_date: string;
  sales_amount: string;
  order_count: number;
  visitor_count: number;
  conversion_rate: string;
  refund_rate: string;
  avg_order_value: string;
  lead_count: number;
  lead_conversion_rate: string;
}

interface StoreDetail {
  store: StoreInfo;
  metrics: StoreMetric[];
  activities: { id: string; name: string; platform: string; status: string }[];
}

const platformLabels: Record<string, string> = { tmall: "天猫", jd: "京东", pdd: "拼多多", meituan: "美团" };
const platformAccents: Record<string, string> = { tmall: "text-red-400", jd: "text-red-500", pdd: "text-rose-400", meituan: "text-yellow-400" };
const categoryLabels: Record<string, string> = { diamond: "钻石", gold: "黄金", silver: "银饰" };

export default function StoresPage() {
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [selectedStore, setSelectedStore] = useState<StoreDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/stores");
        if (res.ok) {
          const json = await res.json();
          setStores(json.stores || []);
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const selectStore = async (storeId: string) => {
    try {
      const res = await fetch(`/api/stores/${storeId}/metrics`);
      if (res.ok) {
        const json = await res.json();
        setSelectedStore(json);
      }
    } catch {
      // ignore
    }
  };

  // Aggregate metrics
  const m = selectedStore?.metrics || [];
  const totalSales = m.reduce((s, x) => s + parseFloat(x.sales_amount || "0"), 0);
  const totalOrders = m.reduce((s, x) => s + (x.order_count || 0), 0);
  const totalVisitors = m.reduce((s, x) => s + (x.visitor_count || 0), 0);
  const totalLeads = m.reduce((s, x) => s + (x.lead_count || 0), 0);
  const avgConvRate = m.length > 0 ? m.reduce((s, x) => s + parseFloat(x.conversion_rate || "0"), 0) / m.length : 0;
  const avgRefundRate = m.length > 0 ? m.reduce((s, x) => s + parseFloat(x.refund_rate || "0"), 0) / m.length : 0;
  const avgLeadConv = m.length > 0 ? m.reduce((s, x) => s + parseFloat(x.lead_conversion_rate || "0"), 0) / m.length : 0;

  // Daily trend for sparkline
  const dailySales = m
    .slice()
    .reverse()
    .map((x) => parseFloat(x.sales_amount || "0"));

  return (
    <SidebarLayout>
      <div className="p-6">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-slate-100">渠道列表</h1>
          <p className="text-sm text-slate-500 mt-1">各平台渠道运营数据</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Store List */}
          <div className="lg:col-span-1">
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-300">渠道</CardTitle>
              </CardHeader>
              <CardContent className="pt-0 space-y-1.5">
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-14 rounded bg-[#0f1117] animate-pulse" />
                  ))
                ) : (
                  stores.map((store) => (
                    <button
                      key={store.id}
                      onClick={() => selectStore(store.id)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors ${
                        selectedStore?.store.id === store.id
                          ? "border-blue-500/40 bg-blue-500/10"
                          : "border-[#1e2130] bg-[#0f1117] hover:border-[#2a2d3a]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-medium ${platformAccents[store.platform] || "text-slate-400"}`}>
                          {platformLabels[store.platform] || store.platform}
                        </span>
                        <Badge className="text-[10px] bg-slate-500/20 text-slate-400">
                          {categoryLabels[store.category] || store.category}
                        </Badge>
                      </div>
                      <p className="text-sm text-slate-200 mt-1 truncate">{store.store_name}</p>
                      <p className="text-xs text-slate-500">月销 {store.monthly_sales} · 评分 {store.rating}</p>
                    </button>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Store Detail */}
          <div className="lg:col-span-3">
            {!selectedStore ? (
              <div className="flex items-center justify-center py-32 text-slate-600">
                <div className="text-center">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="mx-auto mb-4">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                  <p className="text-sm">选择一个渠道查看数据</p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Store Header */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardContent className="pt-5">
                    <div className="flex items-center gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-medium ${platformAccents[selectedStore.store.platform]}`}>
                            {platformLabels[selectedStore.store.platform]}
                          </span>
                          <h2 className="text-lg font-semibold text-slate-100">{selectedStore.store.store_name}</h2>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          类目: {categoryLabels[selectedStore.store.category] || selectedStore.store.category} · 评分: {selectedStore.store.rating} · SKU: {selectedStore.store.product_count}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Key Metrics */}
                <div className="grid grid-cols-4 gap-3">
                  <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                    <CardContent className="pt-4 pb-4">
                      <p className="text-xs text-slate-500">14日销售额</p>
                      <p className="text-xl font-bold text-emerald-400 mt-1">¥{(totalSales / 10000).toFixed(1)}万</p>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                    <CardContent className="pt-4 pb-4">
                      <p className="text-xs text-slate-500">14日订单</p>
                      <p className="text-xl font-bold text-blue-400 mt-1">{totalOrders.toLocaleString()}</p>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                    <CardContent className="pt-4 pb-4">
                      <p className="text-xs text-slate-500">转化率</p>
                      <p className="text-xl font-bold text-amber-400 mt-1">{(avgConvRate * 100).toFixed(2)}%</p>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                    <CardContent className="pt-4 pb-4">
                      <p className="text-xs text-slate-500">留资转化</p>
                      <p className="text-xl font-bold text-violet-400 mt-1">{(avgLeadConv * 100).toFixed(1)}%</p>
                    </CardContent>
                  </Card>
                </div>

                {/* Sales Trend */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-slate-300">14日销售趋势</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="h-40 flex items-end gap-1.5">
                      {dailySales.map((val, i) => {
                        const maxVal = Math.max(...dailySales, 1);
                        const height = (val / maxVal) * 100;
                        return (
                          <div
                            key={i}
                            className="flex-1 flex flex-col items-center gap-1"
                          >
                            <span className="text-[10px] text-slate-600">{(val / 10000).toFixed(0)}万</span>
                            <div
                              className="w-full rounded-t bg-gradient-to-t from-blue-600 to-blue-400 transition-all duration-200"
                              style={{ height: `${Math.max(height, 4)}%` }}
                            />
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex gap-1.5 mt-1">
                      {dailySales.map((_, i) => (
                        <div key={i} className="flex-1 text-center text-[9px] text-slate-600">
                          {i % 3 === 0 ? `${i + 1}d` : ""}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Detail Table */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-slate-300">每日明细</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#2a2d3a]">
                            <th className="py-2 px-3 text-left text-slate-500 font-medium">日期</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">销售额</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">订单</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">访客</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">转化率</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">留资数</th>
                            <th className="py-2 px-3 text-right text-slate-500 font-medium">退款率</th>
                          </tr>
                        </thead>
                        <tbody>
                          {m.slice(0, 10).map((row) => (
                            <tr key={row.id} className="border-b border-[#1e2130] hover:bg-[#0f1117]">
                              <td className="py-2 px-3 text-slate-300">{new Date(row.metric_date).toLocaleDateString()}</td>
                              <td className="py-2 px-3 text-right text-emerald-400">¥{parseFloat(row.sales_amount || "0").toLocaleString()}</td>
                              <td className="py-2 px-3 text-right text-blue-400">{row.order_count}</td>
                              <td className="py-2 px-3 text-right text-slate-300">{row.visitor_count?.toLocaleString()}</td>
                              <td className="py-2 px-3 text-right text-amber-400">{(parseFloat(row.conversion_rate || "0") * 100).toFixed(2)}%</td>
                              <td className="py-2 px-3 text-right text-violet-400">{row.lead_count}</td>
                              <td className="py-2 px-3 text-right text-slate-400">{(parseFloat(row.refund_rate || "0") * 100).toFixed(2)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
}
