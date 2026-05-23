"use client";

import { useEffect, useState, useCallback } from "react";
import { SidebarLayout } from "@/components/sidebar-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Check, ChevronsUpDown } from "lucide-react";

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

interface PlatformStats {
  storeCount: number;
  totalSales: number;
  totalOrders: number;
  totalVisitors: number;
  totalLeads: number;
}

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

interface Summary {
  totalOrders: number;
  totalGMV: number;
  totalCost: number;
  totalGrossProfit: number;
  avgGrossMargin: number;
}

interface ReportData {
  stores: StoreInfo[];
  platformStats: Record<string, PlatformStats>;
  reportRows: ReportRow[];
  summary: Summary;
}

const platformLabels: Record<string, string> = {
  tmall: "天猫",
  jd: "京东",
  pdd: "拼多多",
  meituan: "美团",
};

const channelFilterOptions: Array<{ key: string; label: string; accent?: string }> = [
  { key: "all", label: "总" },
  { key: "tmall", label: "天猫", accent: "text-red-400" },
  { key: "jd", label: "京东", accent: "text-red-500" },
  { key: "pdd", label: "拼多多", accent: "text-rose-400" },
  { key: "meituan", label: "美团", accent: "text-yellow-400" },
];

const platformAccents: Record<string, string> = {
  tmall: "text-red-400",
  jd: "text-red-500",
  pdd: "text-rose-400",
  meituan: "text-yellow-400",
};

const categoryLabels: Record<string, string> = {
  gold: "黄金",
  diamond: "钻石",
  silver: "银饰",
  gemstone: "宝石",
  pearl: "珍珠",
};

function formatMoney(v: number): string {
  if (Math.abs(v) >= 10000) return `¥${(v / 10000).toFixed(2)}万`;
  return `¥${v.toFixed(2)}`;
}

function formatMoneyCompact(v: number): string {
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return v.toFixed(0);
}

export default function ReportPage() {
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [productIdInput, setProductIdInput] = useState("");
  const [searchProductId, setSearchProductId] = useState("");
  const [productList, setProductList] = useState<Array<{ product_id: string; name: string }>>([]);
  const [comboOpen, setComboOpen] = useState(false);

  const loadData = useCallback(async (platform?: string, productId?: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (platform && platform !== "all") params.set("platform", platform);
      if (productId) params.set("productId", productId);
      const qs = params.toString();
      const res = await fetch(`/api/dashboard/overview${qs ? `?${qs}` : ""}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error("Report load error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load product list for combobox
  useEffect(() => {
    fetch("/api/products")
      .then((r) => r.json())
      .then((json) => {
        const prods = (json.products || json.data || []).map(
          (p: { product_id: string; name: string }) => ({ product_id: p.product_id, name: p.name })
        );
        setProductList(prods);
      })
      .catch(() => {});
  }, []);

  const handleChannelChange = (platform: string) => {
    setChannelFilter(platform);
    loadData(platform, searchProductId);
  };

  const handleProductSearch = () => {
    setSearchProductId(productIdInput.trim());
    loadData(channelFilter, productIdInput.trim());
  };

  const handleClearFilters = () => {
    setChannelFilter("all");
    setProductIdInput("");
    setSearchProductId("");
    loadData();
  };

  // Compute filtered summary from report rows
  const filteredRows = data?.reportRows || [];
  const computedSummary: Summary = {
    totalOrders: filteredRows.reduce((s, r) => s + r.orders, 0),
    totalGMV: filteredRows.reduce((s, r) => s + r.gmv, 0),
    totalCost: filteredRows.reduce((s, r) => s + r.cost, 0),
    totalGrossProfit: filteredRows.reduce((s, r) => s + r.grossProfit, 0),
    avgGrossMargin: 0,
  };
  computedSummary.avgGrossMargin = computedSummary.totalGMV > 0
    ? (computedSummary.totalGrossProfit / computedSummary.totalGMV) * 100
    : 0;

  return (
    <SidebarLayout>
      <div className="p-6">
        {/* Header + Filters */}
        <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold text-slate-100">报表</h1>
            <p className="text-sm text-slate-500 mt-1">订单 / GMV / 成本 / 毛利分析</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {/* Product ID Combobox */}
            <Popover open={comboOpen} onOpenChange={setComboOpen}>
              <PopoverTrigger asChild>
                <button
                  role="combobox"
                  aria-expanded={comboOpen}
                  className="flex items-center gap-2 h-8 w-56 rounded-md border border-[#2a2d3a] bg-[#0f1117] px-3 text-xs text-slate-200 hover:border-[#3b82f6] transition-colors"
                >
                  <span className="flex-1 text-left truncate">
                    {searchProductId || "选择商品ID筛选"}
                  </span>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0 bg-[#1a1d27] border-[#2a2d3a]" align="start">
                <Command className="bg-transparent">
                  <CommandInput
                    placeholder="搜索商品ID或名称..."
                    className="h-8 text-xs text-slate-200 placeholder:text-slate-600"
                    value={productIdInput}
                    onValueChange={setProductIdInput}
                  />
                  <CommandList className="max-h-52">
                    <CommandEmpty className="py-3 text-center text-xs text-slate-500">未找到商品</CommandEmpty>
                    <CommandGroup>
                      {productList
                        .filter((p) => {
                          if (!productIdInput) return true;
                          const q = productIdInput.toLowerCase();
                          return p.product_id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
                        })
                        .slice(0, 50)
                        .map((p) => (
                          <CommandItem
                            key={p.product_id}
                            value={`${p.product_id} ${p.name}`}
                            onSelect={() => {
                              setSearchProductId(p.product_id);
                              setProductIdInput("");
                              setComboOpen(false);
                              loadData(channelFilter, p.product_id);
                            }}
                            className="text-xs text-slate-300 hover:bg-[#2a2d3a] cursor-pointer"
                          >
                            <Check className={`mr-2 h-3.5 w-3.5 ${searchProductId === p.product_id ? "text-blue-400" : "text-transparent"}`} />
                            <span className="font-mono text-blue-400 mr-2">{p.product_id}</span>
                            <span className="text-slate-500 truncate">{p.name}</span>
                          </CommandItem>
                        ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {searchProductId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchProductId("");
                  setProductIdInput("");
                  loadData(channelFilter);
                }}
                className="h-8 text-xs text-slate-400 hover:text-slate-200 px-2"
              >
                清除
              </Button>
            )}
            {/* Channel Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500 mr-1">渠道</span>
              {channelFilterOptions.map((opt) => (
                <Button
                  key={opt.key}
                  variant={channelFilter === opt.key ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleChannelChange(opt.key)}
                  className={channelFilter === opt.key ? "bg-blue-600 text-white h-7 text-xs" : "border-[#2a2d3a] text-slate-400 hover:text-slate-200 h-7 text-xs"}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            {/* Clear */}
            {(channelFilter !== "all" || searchProductId) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearFilters}
                className="text-slate-500 hover:text-slate-300 h-7 text-xs"
              >
                清除筛选
              </Button>
            )}
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-4 gap-4 mb-6">
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="pt-5">
              <p className="text-xs text-slate-500">总订单</p>
              <p className="text-2xl font-bold text-blue-400 mt-1">{computedSummary.totalOrders.toLocaleString()}</p>
              <p className="text-xs text-slate-600 mt-1">筛选结果合计</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="pt-5">
              <p className="text-xs text-slate-500">总GMV</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">{formatMoney(computedSummary.totalGMV)}</p>
              <p className="text-xs text-slate-600 mt-1">筛选结果合计</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="pt-5">
              <p className="text-xs text-slate-500">总成本</p>
              <p className="text-2xl font-bold text-amber-400 mt-1">{formatMoney(computedSummary.totalCost)}</p>
              <p className="text-xs text-slate-600 mt-1">筛选结果合计</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="pt-5">
              <p className="text-xs text-slate-500">总毛利</p>
              <p className={`text-2xl font-bold mt-1 ${computedSummary.totalGrossProfit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {formatMoney(computedSummary.totalGrossProfit)}
              </p>
              <p className="text-xs text-slate-600 mt-1">
                毛利率 <span className={computedSummary.avgGrossMargin >= 0 ? "text-emerald-500" : "text-red-500"}>
                  {computedSummary.avgGrossMargin.toFixed(1)}%
                </span>
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Report Table */}
        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <div className="px-5 py-4 border-b border-[#2a2d3a] flex items-center justify-between">
            <h2 className="text-sm font-medium text-slate-200">商品渠道报表</h2>
            <span className="text-xs text-slate-500">{filteredRows.length} 条记录</span>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="p-8 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-10 rounded bg-[#0f1117] animate-pulse" />
                ))}
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="p-12 text-center">
                <svg className="mx-auto h-12 w-12 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="mt-3 text-sm text-slate-500">暂无数据，请调整筛选条件</p>
              </div>
            ) : (
              <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                <thead>
                  <tr className="bg-[#0f1117]">
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>商品ID</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>商品名称</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>品类</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>渠道</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>渠道店铺</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>售价</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>成本价</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>订单</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>GMV</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>成本</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>毛利</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>毛利率</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>可用库存</th>
                    <th className="text-center text-xs font-semibold text-slate-400 py-3 px-3 border-b border-[#2a2d3a]" style={{ whiteSpace: "nowrap" }}>已分配</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row, idx) => (
                    <tr
                      key={`${row.productId}-${row.channelId}-${idx}`}
                      className="hover:bg-[#1e2130] transition-colors"
                      style={{ borderBottom: "1px solid #2a2d3a" }}
                    >
                      <td className="text-center text-xs text-blue-400 font-mono py-2.5 px-3">{row.productId}</td>
                      <td className="text-center text-xs text-slate-200 py-2.5 px-3" style={{ whiteSpace: "nowrap" }}>{row.productName}</td>
                      <td className="text-center text-xs text-slate-400 py-2.5 px-3">{categoryLabels[row.productCategory] || row.productCategory}</td>
                      <td className="text-center text-xs py-2.5 px-3">
                        {row.channel === "-" ? (
                          <span className="text-slate-600">-</span>
                        ) : (
                          <span className={`font-medium ${platformAccents[row.channel] || "text-slate-400"}`}>
                            {platformLabels[row.channel] || row.channel}
                          </span>
                        )}
                      </td>
                      <td className="text-center text-xs text-slate-400 py-2.5 px-3" style={{ whiteSpace: "nowrap" }}>{row.channelName}</td>
                      <td className="text-center text-xs text-slate-200 py-2.5 px-3">¥{row.price.toFixed(2)}</td>
                      <td className="text-center text-xs text-slate-400 py-2.5 px-3">¥{row.costPrice.toFixed(2)}</td>
                      <td className="text-center text-xs text-blue-400 py-2.5 px-3">{row.orders.toLocaleString()}</td>
                      <td className="text-center text-xs text-emerald-400 py-2.5 px-3">{formatMoneyCompact(row.gmv)}</td>
                      <td className="text-center text-xs text-amber-400 py-2.5 px-3">{formatMoneyCompact(row.cost)}</td>
                      <td className={`text-center text-xs font-medium py-2.5 px-3 ${row.grossProfit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                        {row.grossProfit >= 0 ? "" : "-"}{formatMoneyCompact(Math.abs(row.grossProfit))}
                      </td>
                      <td className={`text-center text-xs font-medium py-2.5 px-3 ${row.grossMargin >= 30 ? "text-emerald-400" : row.grossMargin >= 0 ? "text-amber-400" : "text-red-400"}`}>
                        {row.grossMargin.toFixed(1)}%
                      </td>
                      <td className="text-center text-xs text-slate-300 py-2.5 px-3">
                        {row.availableStock < 50 ? (
                          <span className="text-amber-400">{row.availableStock}</span>
                        ) : (
                          row.availableStock
                        )}
                      </td>
                      <td className="text-center text-xs text-slate-400 py-2.5 px-3">{row.allocatedStock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        {/* Platform Summary Cards */}
        {data?.platformStats && Object.keys(data.platformStats).length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
            {Object.entries(data.platformStats).map(([platform, stats]) => {
              const platformCost = filteredRows
                .filter(r => r.channel === platform)
                .reduce((s, r) => s + r.cost, 0);
              const platformGP = filteredRows
                .filter(r => r.channel === platform)
                .reduce((s, r) => s + r.grossProfit, 0);
              const platformGM = stats.totalSales > 0 ? (platformGP / stats.totalSales) * 100 : 0;

              return (
                <Card
                  key={platform}
                  className="bg-[#1a1d27] border-[#2a2d3a]"
                >
                  <div className="px-4 pt-4 pb-1">
                    <p className={`text-sm font-medium ${platformAccents[platform] || "text-slate-300"}`}>
                      {platformLabels[platform] || platform}
                    </p>
                  </div>
                  <CardContent className="pt-2 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">渠道数</span>
                      <span className="text-slate-300">{stats.storeCount}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">GMV</span>
                      <span className="text-emerald-400">{formatMoney(stats.totalSales)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">成本</span>
                      <span className="text-amber-400">{formatMoney(platformCost)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">毛利</span>
                      <span className={platformGP >= 0 ? "text-emerald-400" : "text-red-400"}>
                        {formatMoney(platformGP)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">毛利率</span>
                      <span className={platformGM >= 30 ? "text-emerald-400" : platformGM >= 0 ? "text-amber-400" : "text-red-400"}>
                        {platformGM.toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">订单</span>
                      <span className="text-blue-400">{stats.totalOrders.toLocaleString()}</span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </SidebarLayout>
  );
}
