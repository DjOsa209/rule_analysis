"use client";

import { useEffect, useState, useRef } from "react";
import { SidebarLayout } from "@/components/sidebar-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

interface StoreInfo {
  id: string;
  platform: string;
  store_name: string;
  store_id: string;
  status: string;
  category: string;
}

interface InventoryItem {
  id: string;
  product_id: string;
  channel_id: string | null;
  available_stock: number;
  safety_stock: number;
  allocated_stock: number;
  locked_stock: number;
  warehouse: string | null;
  sku_code: string | null;
  updated_at: string | null;
}

interface ChannelRelation {
  id: string;
  product_id: string;
  store_id: string;
  channel_product_id: string | null;
  status: string;
  listed_at: string | null;
}

interface ProductInfo {
  id: string;
  product_id: string;
  name: string;
  image_url: string | null;
  channels: string[];
  status: string;
  category: string | null;
  sku_count: number;
  price: string | null;
  cost_price: string | null;
  positive_review_rate: string | null;
  channel_price: Record<string, string> | null;
  created_at: string;
  inventory: InventoryItem[];
  channelRelations: ChannelRelation[];
}

interface ProductDetail {
  product: ProductInfo;
  channelRelations: (ChannelRelation & { stores?: StoreInfo })[];
  inventory: InventoryItem[];
}

const platformLabels: Record<string, string> = { tmall: "天猫", jd: "京东", pdd: "拼多多", meituan: "美团" };
const platformColors: Record<string, string> = {
  tmall: "bg-red-500/20 text-red-400 border-red-500/30",
  jd: "bg-red-600/20 text-red-500 border-red-600/30",
  pdd: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  meituan: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
};
const categoryLabels: Record<string, string> = { diamond: "钻石", gold: "黄金", silver: "银饰", pearl: "珍珠", jade: "翡翠" };
const statusLabels: Record<string, string> = { active: "启用", inactive: "停用", expired: "失效" };
const statusColors: Record<string, string> = {
  active: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  inactive: "bg-slate-500/20 text-slate-400 border-slate-500/30",
  expired: "bg-red-500/20 text-red-400 border-red-500/30",
};

export default function ProductsPage() {
  const [products, setProducts] = useState<ProductInfo[]>([]);
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingInventory, setEditingInventory] = useState<Record<string, string>>({});

  // Create form state
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formChannels, setFormChannels] = useState<string[]>([]);
  const [formImageUrl, setFormImageUrl] = useState("");
  const [formInitialStock, setFormInitialStock] = useState("0");
  const [formSafetyStock, setFormSafetyStock] = useState("0");
  const [formWarehouse, setFormWarehouse] = useState("默认仓");
  const [formPrice, setFormPrice] = useState("");
  const [formCostPrice, setFormCostPrice] = useState("");
  const [formReviewRate, setFormReviewRate] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingField, setEditingField] = useState<Record<string, string>>({});
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadProducts();
    loadStores();
  }, []);

  async function loadProducts() {
    setLoading(true);
    try {
      const res = await fetch("/api/products");
      if (res.ok) {
        const json = await res.json();
        setProducts(json.products || []);
      }
    } catch (err) {
      console.error("Load products error:", err);
    } finally {
      setLoading(false);
    }
  }

  async function loadStores() {
    try {
      const res = await fetch("/api/stores");
      if (res.ok) {
        const json = await res.json();
        setStores(json.stores || []);
      }
    } catch (err) {
      console.error("Load stores error:", err);
    }
  }

  async function loadProductDetail(productId: string) {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/products/${productId}`);
      if (res.ok) {
        const json = await res.json();
        setSelectedProduct(json);
      }
    } catch (err) {
      console.error("Load product detail error:", err);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleCreate() {
    if (!formName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formName.trim(),
          category: formCategory || null,
          channels: formChannels,
          image_url: formImageUrl || null,
          channelStoreIds: formChannels,
          initialStock: parseInt(formInitialStock) || 0,
          safetyStock: parseInt(formSafetyStock) || 0,
          warehouse: formWarehouse,
          price: parseFloat(formPrice) || 0,
          cost_price: parseFloat(formCostPrice) || 0,
          positive_review_rate: parseFloat(formReviewRate) || 0,
        }),
      });
      if (res.ok) {
        setShowCreateDialog(false);
        resetForm();
        loadProducts();
      }
    } catch (err) {
      console.error("Create product error:", err);
    } finally {
      setCreating(false);
    }
  }

  function resetForm() {
    setFormName("");
    setFormCategory("");
    setFormChannels([]);
    setFormImageUrl("");
    setFormInitialStock("0");
    setFormSafetyStock("0");
    setFormWarehouse("默认仓");
    setFormPrice("");
    setFormCostPrice("");
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Read as data URL for preview (in production would upload to OSS)
    const reader = new FileReader();
    reader.onload = (ev) => {
      setFormImageUrl(ev.target?.result as string);
    };
    reader.readAsDataURL(file);
  }

  async function updateInventory(inventoryId: string, field: string, value: string) {
    if (!selectedProduct) return;
    try {
      const res = await fetch(`/api/products/${selectedProduct.product.id}/inventory`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inventoryId, [field]: parseInt(value) || 0 }),
      });
      if (res.ok) {
        loadProductDetail(selectedProduct.product.id);
      }
    } catch (err) {
      console.error("Update inventory error:", err);
    }
  }

  async function updateProduct(field: string, value: string) {
    if (!selectedProduct) return;
    try {
      const res = await fetch(`/api/products/${selectedProduct.product.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (res.ok) {
        loadProductDetail(selectedProduct.product.id);
        loadProducts();
      }
    } catch (err) {
      console.error("Update product error:", err);
    }
  }

  async function updateChannelPrice(storeId: string, price: string) {
    if (!selectedProduct) return;
    const currentChannelPrice = selectedProduct.product.channel_price || {};
    const updated = { ...currentChannelPrice, [storeId]: price };
    try {
      const res = await fetch(`/api/products/${selectedProduct.product.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel_price: updated }),
      });
      if (res.ok) {
        loadProductDetail(selectedProduct.product.id);
      }
    } catch (err) {
      console.error("Update channel price error:", err);
    }
  }

  function toggleChannel(storeId: string) {
    setFormChannels((prev) =>
      prev.includes(storeId) ? prev.filter((c) => c !== storeId) : [...prev, storeId]
    );
  }

  // Group stores by platform
  const storesByPlatform = stores.reduce<Record<string, StoreInfo[]>>((acc, s) => {
    if (!acc[s.platform]) acc[s.platform] = [];
    acc[s.platform].push(s);
    return acc;
  }, {});

  // Calculate total stock for a product
  function getTotalStock(product: ProductInfo): number {
    return product.inventory.reduce((sum, inv) => sum + inv.available_stock, 0);
  }

  // Get channel stores for a product detail
  function getChannelStore(channelRel: ChannelRelation & { stores?: StoreInfo }): StoreInfo | null {
    return channelRel.stores || null;
  }

  return (
    <SidebarLayout>
      <div className="p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-lg font-semibold text-slate-100">商品管理</h1>
            <p className="text-sm text-slate-400 mt-1">管理商品信息、库存与渠道关联</p>
          </div>
          <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
            <DialogTrigger asChild>
              <Button className="bg-blue-600 hover:bg-blue-700 text-white">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mr-1.5">
                  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                新建商品
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-[#1a1d27] border-[#2a2d3a] text-slate-100 max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="text-slate-100">新建商品</DialogTitle>
              </DialogHeader>

              <div className="space-y-4 py-2">
                {/* Product Name */}
                <div className="space-y-2">
                  <Label className="text-slate-300">商品名称 *</Label>
                  <Input
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="输入商品名称"
                    className="bg-[#0f1117] border-[#2a2d3a] text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                {/* Category */}
                <div className="space-y-2">
                  <Label className="text-slate-300">品类</Label>
                  <Select value={formCategory} onValueChange={setFormCategory}>
                    <SelectTrigger className="bg-[#0f1117] border-[#2a2d3a] text-slate-100">
                      <SelectValue placeholder="选择品类" />
                    </SelectTrigger>
                    <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                      {Object.entries(categoryLabels).map(([key, label]) => (
                        <SelectItem key={key} value={key}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Price & Cost */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label className="text-slate-300">售价 (元)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={formPrice}
                      onChange={(e) => setFormPrice(e.target.value)}
                      placeholder="0.00"
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100 placeholder:text-slate-500"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-300">成本价 (元)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={formCostPrice}
                      onChange={(e) => setFormCostPrice(e.target.value)}
                      placeholder="0.00"
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100 placeholder:text-slate-500"
                    />
                  </div>
                </div>

                {/* Image Upload */}
                <div className="space-y-2">
                  <Label className="text-slate-300">商品头图</Label>
                  <div className="flex gap-3 items-start">
                    <div
                      className="w-20 h-20 rounded-lg border-2 border-dashed border-[#2a2d3a] bg-[#0f1117] flex items-center justify-center cursor-pointer hover:border-blue-500/50 transition-colors overflow-hidden"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {formImageUrl ? (
                        <img src={formImageUrl} alt="preview" className="w-full h-full object-cover" />
                      ) : (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#4a5568" strokeWidth="1.5">
                          <rect x="3" y="3" width="18" height="18" rx="2" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <path d="M21 15l-5-5L5 21" />
                        </svg>
                      )}
                    </div>
                    <div className="flex-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleImageUpload}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-[#2a2d3a] text-slate-300 hover:bg-[#0f1117]"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        上传图片
                      </Button>
                      <p className="text-xs text-slate-500 mt-1.5">支持 JPG/PNG，建议 400x400</p>
                    </div>
                  </div>
                </div>

                {/* Channels */}
                <div className="space-y-2">
                  <Label className="text-slate-300">应用渠道</Label>
                  <div className="space-y-2">
                    {Object.entries(storesByPlatform).map(([platform, platformStores]) => (
                      <div key={platform}>
                        <p className="text-xs text-slate-500 mb-1.5">{platformLabels[platform] || platform}</p>
                        <div className="flex flex-wrap gap-2">
                          {platformStores.map((store) => {
                            const selected = formChannels.includes(store.id);
                            return (
                              <button
                                key={store.id}
                                type="button"
                                onClick={() => toggleChannel(store.id)}
                                className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                                  selected
                                    ? "border-blue-500/50 bg-blue-500/10 text-blue-400"
                                    : "border-[#2a2d3a] bg-[#0f1117] text-slate-400 hover:border-[#3a3d4a]"
                                }`}
                              >
                                {store.store_name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  {formChannels.length > 0 && (
                    <p className="text-xs text-slate-500">已选 {formChannels.length} 个渠道</p>
                  )}
                </div>

                <Separator className="bg-[#2a2d3a]" />

                {/* Price Config */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">售价 (元)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={formPrice}
                      onChange={(e) => setFormPrice(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">成本价 (元)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={formCostPrice}
                      onChange={(e) => setFormCostPrice(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">好评率 (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      placeholder="95.00"
                      value={formReviewRate}
                      onChange={(e) => setFormReviewRate(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                </div>

                <Separator className="bg-[#2a2d3a]" />

                {/* Stock Config */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">初始库存</Label>
                    <Input
                      type="number"
                      value={formInitialStock}
                      onChange={(e) => setFormInitialStock(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">安全库存</Label>
                    <Input
                      type="number"
                      value={formSafetyStock}
                      onChange={(e) => setFormSafetyStock(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-slate-300 text-xs">仓库</Label>
                    <Input
                      value={formWarehouse}
                      onChange={(e) => setFormWarehouse(e.target.value)}
                      className="bg-[#0f1117] border-[#2a2d3a] text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setShowCreateDialog(false)} className="border-[#2a2d3a] text-slate-300">
                  取消
                </Button>
                <Button
                  onClick={handleCreate}
                  disabled={!formName.trim() || creating}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {creating ? "创建中..." : "创建商品"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        {/* Main Content */}
        <div className="flex gap-6">
          {/* Left: Product List */}
          <div className="w-[420px] flex-shrink-0">
            <Card className="bg-[#1a1d27] border-[#2a2d3a]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-slate-300">
                  商品列表
                  <span className="text-slate-500 font-normal ml-2">({products.length})</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-16 rounded-lg bg-[#0f1117] animate-pulse" />
                    ))}
                  </div>
                ) : products.length === 0 ? (
                  <div className="py-12 text-center">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#3a3d4a" strokeWidth="1.2" className="mx-auto mb-3">
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                      <line x1="12" y1="22.08" x2="12" y2="12" />
                    </svg>
                    <p className="text-sm text-slate-500">暂无商品，点击右上角新建</p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[calc(100vh-220px)] overflow-y-auto pr-1">
                    {products.map((product) => {
                      const isSelected = selectedProduct?.product.id === product.id;
                      const totalStock = getTotalStock(product);
                      const isLowStock = product.inventory.some(
                        (inv) => inv.available_stock <= inv.safety_stock && inv.safety_stock > 0
                      );
                      return (
                        <button
                          key={product.id}
                          onClick={() => loadProductDetail(product.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors ${
                            isSelected
                              ? "border-blue-500/40 bg-blue-500/5"
                              : "border-[#2a2d3a] bg-[#0f1117] hover:border-[#3a3d4a]"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            {/* Thumbnail */}
                            <div className="w-11 h-11 rounded-md bg-[#1a1d27] border border-[#2a2d3a] flex items-center justify-center overflow-hidden flex-shrink-0">
                              {product.image_url ? (
                                <img src={product.image_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4a5568" strokeWidth="1.2">
                                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                                </svg>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-slate-200 truncate">{product.name}</span>
                                <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${statusColors[product.status] || "bg-slate-500/20 text-slate-400"}`}>
                                  {statusLabels[product.status] || product.status}
                                </Badge>
                              </div>
                              <div className="flex items-center gap-3 mt-1">
                                <span className="text-xs text-slate-500 font-mono">{product.product_id}</span>
                                {product.category && (
                                  <span className="text-xs text-slate-500">{categoryLabels[product.category] || product.category}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-3 mt-1">
                                <span className="text-xs text-amber-400">¥{parseFloat(product.price || "0").toFixed(2)}</span>
                                <span className="text-xs text-slate-400">库存 {totalStock}</span>
                                {parseFloat(product.positive_review_rate || "0") > 0 && (
                                  <span className="text-xs text-emerald-400">好评 {parseFloat(product.positive_review_rate || "0").toFixed(1)}%</span>
                                )}
                                {isLowStock && (
                                  <span className="text-xs text-amber-400">库存预警</span>
                                )}
                                <span className="text-xs text-slate-500">{product.channelRelations?.length || 0} 渠道</span>
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right: Product Detail */}
          <div className="flex-1 min-w-0">
            {!selectedProduct ? (
              <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                <CardContent className="py-20 text-center">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#3a3d4a" strokeWidth="1.2" className="mx-auto mb-3">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  </svg>
                  <p className="text-sm text-slate-500">选择一个商品查看详情</p>
                </CardContent>
              </Card>
            ) : detailLoading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-24 rounded-lg bg-[#1a1d27] animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Product Info Card */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardContent className="p-5">
                    <div className="flex gap-5">
                      {/* Image */}
                      <div className="w-24 h-24 rounded-lg bg-[#0f1117] border border-[#2a2d3a] flex items-center justify-center overflow-hidden flex-shrink-0">
                        {selectedProduct.product.image_url ? (
                          <img src={selectedProduct.product.image_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4a5568" strokeWidth="1.2">
                            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                          </svg>
                        )}
                      </div>
                      {/* Info */}
                      <div className="flex-1">
                        <div className="flex items-center gap-3">
                          <h2 className="text-base font-semibold text-slate-100">{selectedProduct.product.name}</h2>
                          <Badge variant="outline" className={`text-xs ${statusColors[selectedProduct.product.status] || ""}`}>
                            {statusLabels[selectedProduct.product.status] || selectedProduct.product.status}
                          </Badge>
                          {/* Status change dropdown */}
                          <Select
                            value={selectedProduct.product.status}
                            onValueChange={(val) => updateProduct("status", val)}
                          >
                            <SelectTrigger className="h-7 w-24 bg-[#0f1117] border-[#2a2d3a] text-xs text-slate-400">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="bg-[#1a1d27] border-[#2a2d3a]">
                              <SelectItem value="active">启用</SelectItem>
                              <SelectItem value="inactive">停用</SelectItem>
                              <SelectItem value="expired">失效</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center gap-4 mt-2 text-sm">
                          <span className="text-slate-500">商品ID</span>
                          <span className="text-blue-400 font-mono">{selectedProduct.product.product_id}</span>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  onClick={() => navigator.clipboard.writeText(selectedProduct.product.product_id)}
                                  className="text-slate-500 hover:text-slate-300"
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                  </svg>
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>复制商品ID</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                          {selectedProduct.product.category && (
                            <>
                              <span className="text-slate-500">品类</span>
                              <span className="text-slate-300">{categoryLabels[selectedProduct.product.category] || selectedProduct.product.category}</span>
                            </>
                          )}
                          <span className="text-slate-500">SKU数</span>
                          <span className="text-slate-300">{selectedProduct.product.sku_count}</span>
                        </div>
                        {/* Price row - editable */}
                        <div className="flex items-center gap-4 mt-2 text-sm">
                          <span className="text-slate-500">售价</span>
                          {editingField["price"] ? (
                            <input
                              type="number"
                              step="0.01"
                              className="w-24 bg-[#0f1117] border border-blue-500/50 rounded px-2 py-0.5 text-right text-amber-400 text-sm"
                              defaultValue={selectedProduct.product.price || "0"}
                              autoFocus
                              onBlur={(e) => { updateProduct("price", e.target.value); setEditingField({}); }}
                              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                            />
                          ) : (
                            <span
                              className="text-amber-400 font-medium cursor-pointer hover:text-amber-300"
                              onClick={() => setEditingField({ price: "true" })}
                            >
                              ¥{parseFloat(selectedProduct.product.price || "0").toFixed(2)}
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline ml-1 opacity-50">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </span>
                          )}
                          <span className="text-slate-500">成本价</span>
                          {editingField["cost_price"] ? (
                            <input
                              type="number"
                              step="0.01"
                              className="w-24 bg-[#0f1117] border border-blue-500/50 rounded px-2 py-0.5 text-right text-slate-300 text-sm"
                              defaultValue={selectedProduct.product.cost_price || "0"}
                              autoFocus
                              onBlur={(e) => { updateProduct("cost_price", e.target.value); setEditingField({}); }}
                              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                            />
                          ) : (
                            <span
                              className="text-slate-300 cursor-pointer hover:text-blue-400"
                              onClick={() => setEditingField({ cost_price: "true" })}
                            >
                              ¥{parseFloat(selectedProduct.product.cost_price || "0").toFixed(2)}
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline ml-1 opacity-50">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </span>
                          )}
                          {parseFloat(selectedProduct.product.price || "0") > 0 && parseFloat(selectedProduct.product.cost_price || "0") > 0 && (
                            <>
                              <span className="text-slate-500">毛利</span>
                              <span className="text-emerald-400">
                                ¥{((parseFloat(selectedProduct.product.price || "0") - parseFloat(selectedProduct.product.cost_price || "0"))).toFixed(2)}
                                <span className="text-xs text-slate-500 ml-1">
                                  ({((parseFloat(selectedProduct.product.price || "0") - parseFloat(selectedProduct.product.cost_price || "0")) / parseFloat(selectedProduct.product.price || "1") * 100).toFixed(1)}%)
                                </span>
                              </span>
                            </>
                          )}
                          <span className="text-slate-500">好评率</span>
                          {editingField["positive_review_rate"] ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              className="w-20 bg-[#0f1117] border border-blue-500/50 rounded px-2 py-0.5 text-right text-slate-300 text-sm"
                              defaultValue={selectedProduct.product.positive_review_rate || "0"}
                              autoFocus
                              onBlur={(e) => { updateProduct("positive_review_rate", e.target.value); setEditingField({}); }}
                              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                            />
                          ) : (
                            <span
                              className="text-slate-300 cursor-pointer hover:text-blue-400"
                              onClick={() => setEditingField({ positive_review_rate: "true" })}
                            >
                              {parseFloat(selectedProduct.product.positive_review_rate || "0").toFixed(1)}%
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline ml-1 opacity-50">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </span>
                          )}
                          <span>创建于 {new Date(selectedProduct.product.created_at).toLocaleDateString("zh-CN")}</span>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Channel Relations */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm text-slate-300">
                      关联渠道
                      <span className="text-slate-500 font-normal ml-2">({selectedProduct.channelRelations?.length || 0})</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    {selectedProduct.channelRelations?.length === 0 ? (
                      <p className="text-sm text-slate-500 py-4 text-center">暂未关联渠道</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedProduct.channelRelations?.map((rel) => {
                          const store = getChannelStore(rel);
                          const chPrice = selectedProduct.product.channel_price?.[rel.store_id];
                          return (
                            <div key={rel.id} className="flex items-center justify-between p-3 rounded-lg bg-[#0f1117] border border-[#2a2d3a]">
                              <div className="flex items-center gap-3">
                                <Badge variant="outline" className={platformColors[store?.platform || ""] || "border-[#2a2d3a]"}>
                                  {store ? (platformLabels[store.platform] || store.platform) : "未知渠道"}
                                </Badge>
                                <span className="text-sm text-slate-200">{store?.store_name || "未知店铺"}</span>
                                {rel.channel_product_id && (
                                  <span className="text-xs text-slate-500 font-mono">渠道商品ID: {rel.channel_product_id}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-3">
                                {/* Channel-specific price */}
                                {editingField[`ch_price_${rel.store_id}`] ? (
                                  <input
                                    type="number"
                                    step="0.01"
                                    className="w-24 bg-[#0f1117] border border-blue-500/50 rounded px-2 py-0.5 text-right text-amber-400 text-xs"
                                    defaultValue={chPrice || ""}
                                    placeholder={selectedProduct.product.price || "0"}
                                    autoFocus
                                    onBlur={(e) => { updateChannelPrice(rel.store_id, e.target.value); setEditingField({}); }}
                                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                                  />
                                ) : (
                                  <span
                                    className="text-xs text-amber-400 cursor-pointer hover:text-amber-300"
                                    onClick={() => setEditingField({ [`ch_price_${rel.store_id}`]: "true" })}
                                  >
                                    {chPrice ? `¥${parseFloat(chPrice).toFixed(2)}` : "未设售价"}
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline ml-1 opacity-40">
                                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                    </svg>
                                  </span>
                                )}
                                <Badge variant="outline" className={rel.status === "active" ? "bg-emerald-500/20 text-emerald-400" : "bg-slate-500/20 text-slate-400"}>
                                  {rel.status === "active" ? "在售" : "下架"}
                                </Badge>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Inventory Management */}
                <Card className="bg-[#1a1d27] border-[#2a2d3a]">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm text-slate-300">库存管理</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    {selectedProduct.inventory.length === 0 ? (
                      <p className="text-sm text-slate-500 py-4 text-center">暂无库存记录</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-[#2a2d3a]">
                              <th className="text-left py-2 px-3 text-slate-500 font-medium text-xs">仓库</th>
                              <th className="text-left py-2 px-3 text-slate-500 font-medium text-xs">SKU编码</th>
                              <th className="text-right py-2 px-3 text-slate-500 font-medium text-xs">可用库存</th>
                              <th className="text-right py-2 px-3 text-slate-500 font-medium text-xs">安全库存</th>
                              <th className="text-right py-2 px-3 text-slate-500 font-medium text-xs">已分配</th>
                              <th className="text-right py-2 px-3 text-slate-500 font-medium text-xs">锁定</th>
                              <th className="text-center py-2 px-3 text-slate-500 font-medium text-xs">状态</th>
                              <th className="text-center py-2 px-3 text-slate-500 font-medium text-xs">操作</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedProduct.inventory.map((inv) => {
                              const isLow = inv.safety_stock > 0 && inv.available_stock <= inv.safety_stock;
                              return (
                                <tr key={inv.id} className="border-b border-[#2a2d3a]/50">
                                  <td className="py-2.5 px-3 text-slate-300">{inv.warehouse || "-"}</td>
                                  <td className="py-2.5 px-3 text-slate-400 font-mono text-xs">{inv.sku_code || "-"}</td>
                                  <td className="py-2.5 px-3 text-right">
                                    {editingInventory[inv.id] === "available" ? (
                                      <input
                                        type="number"
                                        className="w-20 bg-[#0f1117] border border-[#2a2d3a] rounded px-2 py-0.5 text-right text-slate-100 text-xs"
                                        defaultValue={inv.available_stock}
                                        autoFocus
                                        onBlur={(e) => {
                                          updateInventory(inv.id, "available_stock", e.target.value);
                                          setEditingInventory((prev) => ({ ...prev, [inv.id]: "" }));
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                        }}
                                      />
                                    ) : (
                                      <span
                                        className={`cursor-pointer hover:text-blue-400 ${isLow ? "text-amber-400" : "text-slate-200"}`}
                                        onClick={() => setEditingInventory((prev) => ({ ...prev, [inv.id]: "available" }))}
                                      >
                                        {inv.available_stock}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    {editingInventory[inv.id] === "safety" ? (
                                      <input
                                        type="number"
                                        className="w-20 bg-[#0f1117] border border-[#2a2d3a] rounded px-2 py-0.5 text-right text-slate-100 text-xs"
                                        defaultValue={inv.safety_stock}
                                        autoFocus
                                        onBlur={(e) => {
                                          updateInventory(inv.id, "safety_stock", e.target.value);
                                          setEditingInventory((prev) => ({ ...prev, [inv.id]: "" }));
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                        }}
                                      />
                                    ) : (
                                      <span
                                        className="cursor-pointer text-slate-400 hover:text-blue-400"
                                        onClick={() => setEditingInventory((prev) => ({ ...prev, [inv.id]: "safety" }))}
                                      >
                                        {inv.safety_stock}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right text-slate-400">{inv.allocated_stock}</td>
                                  <td className="py-2.5 px-3 text-right text-slate-400">{inv.locked_stock}</td>
                                  <td className="py-2.5 px-3 text-center">
                                    {isLow ? (
                                      <Badge className="bg-amber-500/20 text-amber-400 text-[10px]">预警</Badge>
                                    ) : inv.available_stock > 0 ? (
                                      <Badge className="bg-emerald-500/20 text-emerald-400 text-[10px]">正常</Badge>
                                    ) : (
                                      <Badge className="bg-red-500/20 text-red-400 text-[10px]">缺货</Badge>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-xs text-slate-400 hover:text-blue-400 h-6 px-2"
                                      onClick={() => setEditingInventory((prev) => ({ ...prev, [inv.id]: "available" }))}
                                    >
                                      编辑
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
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
