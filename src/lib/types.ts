// ========== 原文引用结构 ==========

/** 原文引用 — 精确追溯规则来源 */
export interface SourceReference {
  /** 原文片段（保持原文措辞的核心部分） */
  quote: string;
  /** 来源类型：text / document / image / url */
  sourceType?: "text" | "document" | "image" | "url";
  /** 来源标识（文档URL、文件名、图片URL等） */
  sourceId?: string;
  /** 页码（适用于多页文档） */
  pageNumber?: number;
  /** 段落序号（从1开始） */
  paragraphIndex?: number;
  /** 字符区间：原文中的起止位置 [start, end] */
  charRange?: [number, number];
  /** 所属章节/标题（如文档中有明确章节） */
  sectionTitle?: string;
}

// ========== 平台规则结构化数据 ==========

export interface ParsedRule {
  field: string;
  operator: string;
  value: string;
  unit: string;
  description: string;
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

export interface RuleCategory {
  name: string;
  rules: ParsedRule[];
}

/** 平台补贴 */
export interface PlatformSubsidy {
  type: string; // "满减" | "直降" | "流量补贴" | "其他"
  calculationLogic: string; // 补贴计算逻辑原文
  amount?: number; // 补贴金额
  unit?: string;
  isPending: boolean; // 是否待定
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 激励 */
export interface Incentive {
  type: string; // "佣金" | "返点" | "流量券" | "其他"
  amount: number; // 准确数字
  unit: string; // "%" | "元" | "张"
  condition?: string; // 触发条件
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 返佣 - 阶梯计算 */
export interface CommissionTier {
  min: number; // 阶梯下限
  max: number | null; // 阶梯上限, null表示无上限
  rate: number; // 返佣比例
  unit: string;
}

export interface CommissionStructure {
  formula: string; // 阶梯计算公式
  tiers: CommissionTier[];
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 流量 */
export interface TrafficInfo {
  estimatedPV: number; // 预估PV
  source: string; // 流量来源
  period: string; // 时间段
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 选品限制 */
export interface SelectionLimit {
  quantity: number | null; // 数量限制
  eventPrice?: { // 活动售价限制
    maxPrice?: number;
    minPrice?: number;
    discountRate?: number; // 折扣率
  };
  categories: string[]; // 允许/限制品类
  restrictionType: "allow" | "block"; // 允许还是禁止
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 商品说明及图片要求 */
export interface ProductRequirement {
  type: "description" | "image" | "other";
  requirement: string;
  isRequired: boolean;
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
}

/** 平台规则结构化 */
export interface PlatformRules {
  platform: string;
  eventName: string;
  subsidies: PlatformSubsidy[];
  incentives: Incentive[];
  commissions: CommissionStructure[];
  traffic: TrafficInfo[];
  selectionLimits: SelectionLimit[];
  productRequirements: ProductRequirement[];
  categories: RuleCategory[]; // 保留通用分类兜底
}

// ========== 内部规则 ==========

export interface InternalRules {
  /** 预期目标 */
  expectation: {
    type: "sales" | "revenue"; // 销量 or 收入
    target?: number;
    unit?: string;
  };
  /** 选品排序规则 */
  sortingRules: {
    primary: "price" | "cost" | "margin" | "historical_sales" | "aov";
    secondary?: "price" | "cost" | "margin" | "historical_sales" | "aov";
    ascending?: boolean; // 是否升序
  };
  /** 客单价（提示运营输入） */
  aovTarget?: number; // 目标客单价
  /** 其他内部约束 */
  notes?: string;
}

// ========== 选品 SOP ==========

export type SOPType = "sales_volume" | "revenue";

/** 阶梯表 */
export interface TierTable {
  name: string; // "流量补贴阶梯表" | "激励阶梯表"
  type: "traffic_subsidy" | "incentive";
  tiers: {
    level: string; // "第一阶梯" | "第二阶梯" ...
    condition: string; // 触发条件
    value: number; // 补贴/激励值
    unit: string;
  }[];
  needsHumanConfirm: boolean; // 需人工确认
}

/** 选品 SOP 步骤 */
export interface SOPStep {
  step: number;
  title: string;
  description: string;
  status: "pending" | "in_progress" | "completed" | "needs_confirm";
  result?: string;
}

/** 选品 SOP 结果（规划阶段 — 不含 finalSelection） */
export interface SelectionSOPResult {
  sopType: SOPType;
  sopTitle: string; // "拉销量选品SOP" | "拉收入选品SOP"
  steps: SOPStep[];
  candidateProducts: {
    productId: string;
    name: string;
    score: number; // 综合评分
    metrics: {
      inventory: number;
      margin: number; // 毛利率
      cost: number;
      returnRate: number; // 退货率
      repurchaseRate: number; // 复购率
      historicalSales?: number;
      aov?: number; // 客单价
      positiveReviewRate?: number; // 好评率(%)
      estimatedTraffic?: number; // 预估流量
      estimatedSubsidy?: number; // 预估补贴
      estimatedIncentive?: number; // 预估激励
      estimatedProfit?: number; // 预估利润
    };
    channelFit: string[]; // 适配渠道
    recommendation: string; // 推荐理由
    selectionReason?: string; // Agent 推荐选入理由
    riskFlags?: string[]; // 风险标记
  }[];
  tierTables: TierTable[];
  /** @deprecated 规划阶段不再自动生成 finalSelection，由用户确认后执行阶段生成 */
  finalSelection?: string[];
}

/** 用户确认选品结果 */
export interface SelectionConfirmation {
  sopType: SOPType;
  confirmedProductIds: string[]; // 用户勾选确认的商品ID
  tierInputData?: Record<string, number>; // 阶梯表人工输入数据
}

/** 选品执行结果（用户确认后） */
export interface SelectionExecutionResult {
  sopType: SOPType;
  confirmedProducts: {
    productId: string;
    name: string;
    confirmedMetrics: {
      availableStock: number;
      positiveReviewRate?: number; // 好评率(%)
      unitProfit: number; // 单件利润
      margin: number; // 毛利率
      estimatedRevenue: number; // 预估收入
      estimatedProfit: number; // 预估总利润
      estimatedSubsidy: number; // 预估补贴
      estimatedIncentive: number; // 预估激励
    };
    channelAssignments: { channel: string; storeId: string }[]; // 渠道分配
    riskNotes: string[]; // 风险提示
  }[];
  profitSummary: {
    totalEstimatedProfit: number;
    totalSubsidyIncome: number;
    totalIncentiveIncome: number;
    avgMargin: number;
    riskLevel: "low" | "medium" | "high";
  };
  warnings: string[]; // 执行警告
}

// ========== 选品建议（兼容旧接口） ==========

export interface ProductSuggestion {
  category: string;
  priority: "high" | "medium" | "low";
  reason: string;
  skuLimit: number | null;
  keyMetrics: {
    metric: string;
    requirement: string;
    tip: string;
  }[];
  recommendedTags: string[];
  riskPoints: string[];
}

export interface SuggestResult {
  summary: string;
  sopResults: SelectionSOPResult[];
  suggestions: ProductSuggestion[];
  generalAdvice: string[];
  avoidList: {
    type: string;
    reason: string;
    relatedRule: string;
  }[];
}

// ========== 检查清单 ==========

export interface ChecklistItem {
  id: string;
  category: "internal_config" | "risk_detection" | "material" | "other";
  item: string;
  status: "pending" | "confirmed" | "failed" | "skipped";
  sourceRule?: string;
  autoCheckable: boolean;
  notes?: string;
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
  basis?: string; // 判定依据
  calculationFormula?: string; // 计算公式
}

/** 风险检测 */
export interface RiskPoint {
  level: "high" | "medium" | "low";
  type: "sensitive_word" | "loss_warning" | "legal" | "compliance" | "operational" | "financial" | "competitive";
  description: string;
  sourceRule?: string;
  impact: string;
  suggestion: string;
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
  basis?: string; // 风险判定依据
  calculationFormula?: string; // 风险相关计算公式
  /** 敏感词相关 */
  sensitiveWords?: string[];
  detectedIn?: string[]; // 检测范围：商品名、商品详情、宣传物料
  /** 亏损预警相关 */
  lossAmount?: number;
  lossThreshold?: number;
  /** 法律法规相关 */
  regulation?: string;
}

/** 人工确认项 */
export interface HumanConfirmItem {
  id: string;
  field: string;
  reason: string;
  options?: string[];
  defaultAnswer?: string;
  priority: "high" | "medium" | "low";
  confirmed?: boolean;
  confirmedValue?: string;
  sourceQuote?: string; // 兼容旧字段
  sourceRef?: SourceReference; // 结构化原文引用
  basis?: string; // 需人工确认的依据
  calculationFormula?: string; // 相关计算公式
}

// ========== 配置生成 ==========

export interface BackendConfig {
  configName: string;
  platform: string;
  eventName: string;
  productConfig: {
    eligibilityRules: {
      field: string;
      operator: string;
      value: string;
      enabled: boolean;
    }[];
    categoryLimits: {
      category: string;
      maxSku: number;
      enabled: boolean;
    }[];
    exclusionRules: {
      type: string;
      condition: string;
      enabled: boolean;
    }[];
  };
  pricingConfig: {
    priceStrategy: string;
    rules: {
      field: string;
      operator: string;
      value: string;
      enabled: boolean;
    }[];
    maxDiscount: string | null;
  };
  inventoryConfig: {
    minStock: number | null;
    safetyStockRatio: string | null;
    rules: {
      field: string;
      operator: string;
      value: string;
      enabled: boolean;
    }[];
  };
  materialConfig: {
    descriptionReady: boolean;
    imagesReady: boolean;
    pendingItems: string[];
  };
  riskScanResult: {
    sensitiveWordsFound: string[];
    lossWarnings: string[];
    legalRisks: string[];
  };
  syncConfig: {
    autoSync: boolean;
    syncInterval: string;
    conflictResolution: string;
  };
}

// ========== 兼容旧 ParsedRules ==========

export interface ParsedRules {
  platform: string;
  eventName: string;
  categories: RuleCategory[];
  platformRules?: PlatformRules;
  internalRules?: InternalRules;
  checklist?: ChecklistItem[];
  riskPoints?: RiskPoint[];
  humanConfirmItems?: HumanConfirmItem[];
}
