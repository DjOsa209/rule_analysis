# AGENTS.md

## 项目概览

电商平台商品管理平台 —— 支持多渠道（天猫、京东、美团、拼多多）商品管理、活动规则解析、库存管理、选品建议、后台配置生成。核心能力包括：商品创建与内部ID生成、渠道关联、库存管理、规则解析（检查清单/风险标注/人工确认）、选品建议、配置生成。

## 版本技术栈

- **Framework**: Next.js 16 (App Router)
- **Core**: React 19
- **Language**: TypeScript 5
- **UI 组件**: shadcn/ui (Radix UI)
- **Styling**: Tailwind CSS 4
- **LLM SDK**: coze-coding-dev-sdk (SSE 流式输出)
- **Database**: Supabase (PostgreSQL)

## 目录结构

```
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── parse-rules/route.ts            # 规则解析 API (SSE) - 旧接口，保留兼容
│   │   │   ├── suggest-products/route.ts        # 选品建议 API (SSE) - 旧接口，保留兼容
│   │   │   ├── agents/
│   │   │   │   ├── rule-parser/route.ts         # Agent 1: 规则解析 — 结构化规则+原文引用
│   │   │   │   ├── compliance-checker/route.ts  # Agent 2: 合规检测 — 检查清单/风险/人工确认+依据+公式
│   │   │   │   ├── product-selector/route.ts    # Agent 3: 选品决策 — 两阶段（规划+执行）
│   │   │   │   └── selection-validator/route.ts # Agent 4: 选品校验 — 最终checklist+阻断项
│   │   │   │   └── product-selector/route.ts    # Agent 3: 选品决策 — 选品SOP+候选商品+阶梯表+重算
│   │   │   ├── products/route.ts                # 商品 CRUD API（创建自动生成商品ID）
│   │   │   ├── products/[id]/route.ts           # 商品详情/更新/删除 API
│   │   │   ├── products/[id]/inventory/route.ts # 库存管理 API
│   │   │   ├── stores/route.ts                  # 渠道 CRUD API
│   │   │   ├── stores/[id]/metrics/route.ts     # 渠道指标 API
│   │   │   ├── dashboard/overview/route.ts      # 总览看板 API
│   │   │   └── seed-data/route.ts               # 示例数据初始化 API
│   │   ├── products/page.tsx                    # 商品管理页（创建/列表/库存/头图上传）
│   │   ├── stores/page.tsx                      # 渠道列表页
│   │   ├── rules/page.tsx                       # 规则配置页
│   │   ├── checklist/page.tsx                   # 检查与确认页
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx                             # 总览看板页
│   ├── components/
│   │   ├── sidebar-layout.tsx                   # 侧边栏导航布局
│   │   └── ui/                                  # shadcn/ui 组件库
│   ├── lib/
│   │   ├── templates.ts                         # 平台规则模板
│   │   ├── types.ts                             # TypeScript 类型定义
│   │   └── utils.ts
│   └── storage/
│       └── database/
│           ├── shared/schema.ts                 # Drizzle ORM 表结构
│           └── supabase-client.ts               # Supabase 客户端
├── DESIGN.md
├── AGENTS.md
└── package.json
```

## 构建与测试命令

- `pnpm install` - 安装依赖
- `pnpm ts-check` - TypeScript 类型检查
- `pnpm lint --quiet` - ESLint 检查
- `pnpm run build` - 生产构建
- `pnpm run dev` - 开发环境启动

## API 接口

### Agent API（多Agent协作架构）

| 路径 | 方法 | 说明 | 参数 |
|------|------|------|------|
| /api/agents/rule-parser | POST | Agent 1: 规则解析 — 结构化规则+原文引用 | `{ rules, platform?, storeId?, inputType?, imageUrl?, documentUrl?, documentType?, cookie? }` |
| /api/agents/compliance-checker | POST | Agent 2: 合规检测 — 检查清单/风险/人工确认+依据+公式 | `{ parsedRules, platform?, storeId? }` |
| /api/agents/product-selector | POST | Agent 3: 选品决策 — 两阶段（规划+执行） | `{ mode?, parsedRules, platform?, sopType?, productContext?, isRecalculate?, userInput?, confirmedProducts?, tierTables? }` |
| /api/agents/selection-validator | POST | Agent 4: 选品校验 — 校验确认选品是否符合规则，生成最终checklist | `{ parsedRules, confirmedProducts, executionResult, platform? }` |

**Agent 3 两阶段说明**：
- `mode=plan`（默认）：SOP规划+候选商品生成+阶梯表（无finalSelection）
- `mode=execute`：用户确认后执行选品，输入confirmedProducts，输出最终选品结果+渠道分配+风险备注

**Agent 4 校验结果结构**：
- `finalChecklist`: 校验清单数组，每项含 id/category/item/status/severity/basis/calculationFormula/checkResult/sourceRef/affectedProducts/suggestion
- `blockers`: 阻断项数组
- `summary`: 汇总 { totalChecks, passCount, failCount, warningCount, manualCount, blockerCount, overallStatus, overallVerdict }

### 完整主线流程

1. **规则输入/解析** — Agent 1 输入原始规则文本/文档/图片 → 输出结构化规则（含sourceRef原文引用）
2. **选品规划** — Agent 3 (`mode=plan`) 输入结构化规则 → 输出SOP规划+候选商品+阶梯表（无finalSelection）
3. **用户确认** — 前端让用户勾选候选商品 + 输入阶梯数据
4. **选品执行** — Agent 3 (`mode=execute`) 输入确认商品+阶梯表 → 输出最终选品结果+渠道分配+利润汇总+风险备注
5. **校验** — Agent 4 输入结构化规则+确认商品+执行结果 → 输出最终checklist+阻断项+汇总
6. **最终 Checklist** — 检查与确认页展示校验结果，用户逐项确认/驳回

### 旧接口（保留兼容）

| 路径 | 方法 | 说明 | 参数 |
|------|------|------|------|
| /api/parse-rules | POST | 规则解析（旧版，含检查清单/风险/人工确认） | `{ rules, platform?, storeId? }` |
| /api/suggest-products | POST | 选品建议（旧版） | `{ parsedRules, productContext? }` |

### 业务 API

| 路径 | 方法 | 说明 | 参数 |
|------|------|------|------|
| /api/products | GET | 获取商品列表（含库存和渠道关联） | - |
| /api/products | POST | 创建商品（自动生成商品ID） | `{ name, category?, channels?, image_url?, channelStoreIds?, initialStock?, safetyStock?, warehouse? }` |
| /api/products/[id] | GET | 获取商品详情 | - |
| /api/products/[id] | PUT | 更新商品信息 | `{ name?, image_url?, channels?, status?, ... }` |
| /api/products/[id] | DELETE | 删除商品 | - |
| /api/products/[id]/inventory | PUT | 更新库存 | `{ inventoryId, available_stock?, safety_stock?, ... }` |
| /api/stores | GET | 获取渠道列表 | - |
| /api/stores | POST | 创建渠道 | `{ platform, store_name, store_id, category, ... }` |
| /api/stores/[id]/metrics | GET | 获取渠道指标数据 | - |
| /api/dashboard/overview | GET | 总览看板数据 | - |
| /api/seed-data | POST | 初始化示例数据 | - |

SSE API 返回 `text/event-stream`；REST API 返回 `application/json`。

### Agent 协作流程

1. **规则解析 Agent** → 输入原始规则文本/文档/图片 → 输出结构化规则（含原文引用 sourceRef）
2. **合规检测 Agent** → 输入结构化规则 → 输出检查清单/风险点/人工确认项（含判定依据 basis + 计算公式 calculationFormula）
3. **选品决策 Agent** → 两阶段：
   - **阶段1 规划**：输入结构化规则+商品池 → 输出SOP规划+候选商品+阶梯表（无finalSelection）
   - **用户确认**：前端让用户勾选候选商品 → 确认后触发阶段2
   - **阶段2 执行**：输入确认商品+阶梯表 → 输出最终选品结果+渠道分配+利润汇总+风险备注
4. **选品校验 Agent** → 输入结构化规则+确认商品+执行结果 → 输出最终checklist（逐项校验+阻断项+汇总）
5. **最终 Checklist** → 检查与确认页展示校验结果，用户逐项确认/驳回

前端流程：规则配置页 → Agent 1 解析 → Agent 2 合规检测 → Agent 3 规划 → 用户勾选确认 → Agent 3 执行 → Agent 4 校验 → 检查与确认页前端流程：规则配置页 → Agent 1 解析 → Agent 2 合规检测 → Agent 3 规划 → 用户勾选确认 → Agent 3 执行

## 数据库表

- **products** - 商品信息（内部商品ID、名称、头图、品类、应用渠道）
- **product_channels** - 商品-渠道关联（内部商品ID关联各渠道店铺）
- **inventory** - 库存记录（可用库存、安全库存、已分配、锁定、仓库、SKU编码）
- **stores** - 渠道/店铺信息（平台、名称、类目、评分、月销等）
- **activities** - 活动规则记录（含解析结果、检查清单、风险点、人工确认项）
- **store_metrics** - 渠道每日指标（销售额、订单、访客、转化率、留资等）
- **activity_metrics** - 活动指标（GMV、折扣、库存充足率等）

## 开发规范

- 仅使用 pnpm 管理依赖
- LLM 调用必须通过 `coze-coding-dev-sdk`，严禁 Mock
- 消息数组必须显式声明类型：`Array<{ role: "system" | "user" | "assistant"; content: string }>`
- 使用 `HeaderUtils.extractForwardHeaders(request.headers)` 转发请求头
- 禁止隐式 any，函数参数/返回值需明确类型
- 深色主题设计，背景 `#0f1117`，卡片 `#1a1d27`，边框 `#2a2d3a`
- Supabase 客户端通过 `getSupabaseClient()` 获取
- RLS 已启用，开发环境使用 anon key / service role key
- 商品ID自动生成格式：`SP` + 6位日期 + 4位随机数（如 SP2605236937）
- 规则解析输出中每条规则均包含 `sourceQuote`(简略原文片段) 和 `sourceRef`(结构化引用) 字段
- `sourceRef` 结构: `{ quote, sourceType, sourceId, pageNumber, paragraphIndex, charRange, sectionTitle }` — 精确定位到原文的页码、段落、字符区间
