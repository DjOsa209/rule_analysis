"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface DailySales {
  date: string;
  sales: number;
  orders: number;
  cost: number;
  netIncome: number;
}

interface ChannelSales {
  platform: string;
  sales: number;
  orders: number;
  cost: number;
  netIncome: number;
  salesProportion: number;
  netIncomeProportion: number;
}

interface TopProduct {
  product_id: string;
  name: string;
  sales: number;
  cost: number;
  netIncome: number;
  orders: number;
}

interface ChartData {
  dailySales: DailySales[];
  channelSales: ChannelSales[];
  topProductSales: TopProduct[];
  topProductNetIncome: TopProduct[];
  dailyChannelNetIncome: Record<string, unknown>[];
  platformColors: Record<string, string>;
  platformLabels: Record<string, string>;
  summary: {
    totalSales: number;
    totalCost: number;
    totalNetIncome: number;
    totalOrders: number;
  };
}

const PLATFORM_OPTIONS = [
  { value: "all", label: "全部渠道" },
  { value: "tmall", label: "天猫" },
  { value: "jd", label: "京东" },
  { value: "pdd", label: "拼多多" },
  { value: "meituan", label: "美团" },
];

const COLORS = ["#3b82f6", "#ef4444", "#22c55e", "#eab308", "#8b5cf6", "#f97316"];

function formatMoney(v: number): string {
  if (Math.abs(v) >= 10000) {
    return `¥${(v / 10000).toFixed(1)}万`;
  }
  return `¥${v.toFixed(0)}`;
}

function formatMoneyDetail(v: number): string {
  return `¥${v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#1a1d27] border border-[#2a2d3a] rounded-lg px-3 py-2 shadow-lg text-xs">
        <p className="text-slate-300 mb-1">{label}</p>
        {payload.map((entry, index) => (
          <p key={index} style={{ color: entry.color }}>
            {entry.name}: {formatMoneyDetail(entry.value)}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<ChartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState("all");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (platform && platform !== "all") {
        params.set("platform", platform);
      }
      params.set("days", "14");
      const res = await fetch(`/api/dashboard/visualization?${params}`);
      const json = await res.json();
      setData(json);
    } catch (e) {
      console.error("Failed to fetch dashboard data:", e);
    } finally {
      setLoading(false);
    }
  }, [platform]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const platformColors = data?.platformColors || {};
  const platformLabels = data?.platformLabels || {};

  // Get unique platforms for daily channel chart
  const channelPlatforms = data?.dailyChannelNetIncome?.length
    ? Object.keys(data.dailyChannelNetIncome[0]).filter((k) => k !== "date")
    : [];

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-slate-400 text-sm">加载中...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-400 hover:text-slate-100 hover:bg-[#1a1d27]"
            onClick={() => router.back()}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
          </Button>
          <h1 className="text-lg font-semibold text-slate-100">可视化看板</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">渠道筛选</span>
          <Select value={platform} onValueChange={setPlatform}>
            <SelectTrigger className="w-[140px] h-8 text-xs bg-[#1a1d27] border-[#2a2d3a] text-slate-200">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
              {PLATFORM_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-slate-200 text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Summary cards */}
      {data?.summary && (
        <div className="grid grid-cols-4 gap-4">
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="p-4">
              <p className="text-xs text-slate-400 mb-1">14日总销售额</p>
              <p className="text-xl font-semibold text-slate-100">{formatMoney(data.summary.totalSales)}</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="p-4">
              <p className="text-xs text-slate-400 mb-1">14日总订单</p>
              <p className="text-xl font-semibold text-slate-100">{data.summary.totalOrders.toLocaleString()}</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="p-4">
              <p className="text-xs text-slate-400 mb-1">14日总成本</p>
              <p className="text-xl font-semibold text-slate-100">{formatMoney(data.summary.totalCost)}</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1a1d27] border-[#2a2d3a]">
            <CardContent className="p-4">
              <p className="text-xs text-slate-400 mb-1">14日净收入</p>
              <p className={`text-xl font-semibold ${data.summary.totalNetIncome >= 0 ? "text-green-400" : "text-red-400"}`}>
                {formatMoney(data.summary.totalNetIncome)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                毛利率 {data.summary.totalSales > 0 ? ((data.summary.totalNetIncome / data.summary.totalSales) * 100).toFixed(1) : "0"}%
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Row 1: Daily Sales + Daily Net Income */}
      <div className="grid grid-cols-2 gap-4">
        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">每日总销售额</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={data?.dailySales || []}>
                <defs>
                  <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v: string) => v.slice(5)}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                />
                <YAxis
                  tickFormatter={formatMoney}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                  width={70}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  fill="url(#salesGradient)"
                  name="销售额"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">每日净收入（刨除成本）</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={data?.dailySales || []}>
                <defs>
                  <linearGradient id="netGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22c55e" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v: string) => v.slice(5)}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                />
                <YAxis
                  tickFormatter={formatMoney}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                  width={70}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="netIncome"
                  stroke="#22c55e"
                  strokeWidth={2}
                  fill="url(#netGradient)"
                  name="净收入"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Top Product Sales + Top Product Net Income */}
      <div className="grid grid-cols-2 gap-4">
        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">Top 商品销售额</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={data?.topProductSales || []} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={formatMoney}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fill: "#e2e8f0", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                  width={120}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="sales" fill="#3b82f6" radius={[0, 4, 4, 0]} name="销售额" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">Top 商品净收入（刨除成本）</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={data?.topProductNetIncome || []} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={formatMoney}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fill: "#e2e8f0", fontSize: 11 }}
                  axisLine={{ stroke: "#2a2d3a" }}
                  width={120}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="netIncome" name="净收入" radius={[0, 4, 4, 0]}>
                  {(data?.topProductNetIncome || []).map((entry, index) => (
                    <Cell key={index} fill={entry.netIncome >= 0 ? "#22c55e" : "#ef4444"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Channel Sales Pie + Channel Net Income Pie */}
      <div className="grid grid-cols-2 gap-4">
        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">各渠道销售额及占比</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <div className="flex items-center gap-4">
              <ResponsiveContainer width="60%" height={280}>
                <PieChart>
                  <Pie
                    data={data?.channelSales || []}
                    dataKey="sales"
                    nameKey="platform"
                    cx="50%"
                    cy="50%"
                    outerRadius={100}
                    label={({ platform, salesProportion }: { platform: string; salesProportion: number }) =>
                      `${platformLabels[platform] || platform} ${salesProportion.toFixed(1)}%`
                    }
                    labelLine={{ stroke: "#94a3b8" }}
                  >
                    {(data?.channelSales || []).map((entry, index) => (
                      <Cell
                        key={index}
                        fill={platformColors[entry.platform] || COLORS[index % COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number) => formatMoneyDetail(value)}
                    contentStyle={{
                      backgroundColor: "#1a1d27",
                      border: "1px solid #2a2d3a",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#e2e8f0",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              {/* Legend table */}
              <div className="flex-1 space-y-2">
                {(data?.channelSales || [])
                  .sort((a, b) => b.sales - a.sales)
                  .map((ch, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <div
                        className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                        style={{ backgroundColor: platformColors[ch.platform] || COLORS[i % COLORS.length] }}
                      />
                      <span className="text-slate-300 flex-1">{platformLabels[ch.platform] || ch.platform}</span>
                      <span className="text-slate-400">{formatMoney(ch.sales)}</span>
                      <span className="text-slate-500 w-12 text-right">{ch.salesProportion.toFixed(1)}%</span>
                    </div>
                  ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#1a1d27] border-[#2a2d3a]">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-medium text-slate-200">各渠道净收入及占比（刨除成本）</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <div className="flex items-center gap-4">
              <ResponsiveContainer width="60%" height={280}>
                <PieChart>
                  <Pie
                    data={data?.channelSales || []}
                    dataKey="netIncome"
                    nameKey="platform"
                    cx="50%"
                    cy="50%"
                    outerRadius={100}
                    label={({ platform, netIncomeProportion }: { platform: string; netIncomeProportion: number }) =>
                      `${platformLabels[platform] || platform} ${netIncomeProportion.toFixed(1)}%`
                    }
                    labelLine={{ stroke: "#94a3b8" }}
                  >
                    {(data?.channelSales || []).map((entry, index) => (
                      <Cell
                        key={index}
                        fill={platformColors[entry.platform] || COLORS[index % COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number) => formatMoneyDetail(value)}
                    contentStyle={{
                      backgroundColor: "#1a1d27",
                      border: "1px solid #2a2d3a",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#e2e8f0",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              {/* Legend table */}
              <div className="flex-1 space-y-2">
                {(data?.channelSales || [])
                  .sort((a, b) => b.netIncome - a.netIncome)
                  .map((ch, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <div
                        className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                        style={{ backgroundColor: platformColors[ch.platform] || COLORS[i % COLORS.length] }}
                      />
                      <span className="text-slate-300 flex-1">{platformLabels[ch.platform] || ch.platform}</span>
                      <span className={`font-medium ${ch.netIncome >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {formatMoney(ch.netIncome)}
                      </span>
                      <span className="text-slate-500 w-12 text-right">{ch.netIncomeProportion.toFixed(1)}%</span>
                    </div>
                  ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Daily channel net income stacked area */}
      <Card className="bg-[#1a1d27] border-[#2a2d3a]">
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm font-medium text-slate-200">各渠道每日净收入趋势</CardTitle>
        </CardHeader>
        <CardContent className="px-2 pb-4">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={data?.dailyChannelNetIncome || []}>
              <defs>
                {channelPlatforms.map((platform, i) => (
                  <linearGradient key={platform} id={`channelGrad_${platform}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={platformColors[platform] || COLORS[i]} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={platformColors[platform] || COLORS[i]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
              <XAxis
                dataKey="date"
                tickFormatter={(v: string) => v.slice(5)}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                axisLine={{ stroke: "#2a2d3a" }}
              />
              <YAxis
                tickFormatter={formatMoney}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                axisLine={{ stroke: "#2a2d3a" }}
                width={70}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                formatter={(value: string) => platformLabels[value] || value}
                wrapperStyle={{ fontSize: 11, color: "#94a3b8" }}
              />
              {channelPlatforms.map((platform, i) => (
                <Area
                  key={platform}
                  type="monotone"
                  dataKey={platform}
                  stroke={platformColors[platform] || COLORS[i]}
                  strokeWidth={2}
                  fill={`url(#channelGrad_${platform})`}
                  stackId="1"
                  name={platform}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}
