import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, jsonb, index, numeric, serial } from "drizzle-orm/pg-core";

// System table - DO NOT DELETE
export const healthCheck = pgTable("health_check", {
  id: serial().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

// Stores - multi-platform store information
export const stores = pgTable(
  "stores",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    platform: varchar("platform", { length: 20 }).notNull(), // tmall, jd, pdd, meituan
    store_name: varchar("store_name", { length: 128 }).notNull(),
    store_id: varchar("store_id", { length: 64 }).notNull(), // platform store ID
    status: varchar("status", { length: 20 }).notNull().default("active"), // active, inactive
    category: varchar("category", { length: 50 }), // gold, diamond, silver (jewelry category)
    rating: numeric("rating", { precision: 3, scale: 2 }),
    monthly_sales: integer("monthly_sales").default(0),
    product_count: integer("product_count").default(0),
    metadata: jsonb("metadata"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("stores_platform_idx").on(table.platform),
    index("stores_status_idx").on(table.status),
    index("stores_platform_store_idx").on(table.platform, table.store_id),
  ]
);

// Activities - promotion activity records
export const activities = pgTable(
  "activities",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull(),
    platform: varchar("platform", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("draft"), // draft, parsing, parsed, reviewing, approved, rejected
    rules_text: text("rules_text").notNull(),
    parsed_rules: jsonb("parsed_rules"),
    checklist: jsonb("checklist"),
    risk_points: jsonb("risk_points"),
    human_confirm_items: jsonb("human_confirm_items"),
    suggestions: jsonb("suggestions"),
    backend_config: jsonb("backend_config"),
    store_id: varchar("store_id", { length: 36 }).references(() => stores.id),
    start_date: timestamp("start_date", { withTimezone: true }),
    end_date: timestamp("end_date", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("activities_platform_idx").on(table.platform),
    index("activities_status_idx").on(table.status),
    index("activities_store_id_idx").on(table.store_id),
    index("activities_created_at_idx").on(table.created_at),
  ]
);

// Store metrics - daily store performance data
export const storeMetrics = pgTable(
  "store_metrics",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    store_id: varchar("store_id", { length: 36 }).notNull().references(() => stores.id),
    metric_date: timestamp("metric_date", { withTimezone: true }).notNull(),
    sales_amount: numeric("sales_amount", { precision: 12, scale: 2 }).default("0"),
    order_count: integer("order_count").default(0),
    visitor_count: integer("visitor_count").default(0),
    conversion_rate: numeric("conversion_rate", { precision: 5, scale: 4 }).default("0"),
    refund_rate: numeric("refund_rate", { precision: 5, scale: 4 }).default("0"),
    avg_order_value: numeric("avg_order_value", { precision: 10, scale: 2 }).default("0"),
    lead_count: integer("lead_count").default(0),
    lead_conversion_rate: numeric("lead_conversion_rate", { precision: 5, scale: 4 }).default("0"),
    metadata: jsonb("metadata"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("store_metrics_store_id_idx").on(table.store_id),
    index("store_metrics_date_idx").on(table.metric_date),
    index("store_metrics_store_date_idx").on(table.store_id, table.metric_date),
  ]
);

// Activity metrics - activity performance data
export const activityMetrics = pgTable(
  "activity_metrics",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    activity_id: varchar("activity_id", { length: 36 }).notNull().references(() => activities.id),
    store_id: varchar("store_id", { length: 36 }).notNull().references(() => stores.id),
    metric_date: timestamp("metric_date", { withTimezone: true }).notNull(),
    gmv: numeric("gmv", { precision: 12, scale: 2 }).default("0"),
    order_count: integer("order_count").default(0),
    sku_count: integer("sku_count").default(0),
    avg_discount: numeric("avg_discount", { precision: 5, scale: 2 }).default("0"),
    stock_sufficient_rate: numeric("stock_sufficient_rate", { precision: 5, scale: 4 }).default("0"),
    rejected_sku_count: integer("rejected_sku_count").default(0),
    metadata: jsonb("metadata"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("activity_metrics_activity_id_idx").on(table.activity_id),
    index("activity_metrics_store_id_idx").on(table.store_id),
    index("activity_metrics_date_idx").on(table.metric_date),
  ]
);

// Selection Sessions - cached selection suggestions with history
export const selectionSessions = pgTable(
  "selection_sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 256 }), // user-defined session name
    platform: varchar("platform", { length: 20 }).notNull(), // tmall, jd, pdd, meituan
    sop_type: varchar("sop_type", { length: 30 }).notNull().default("sales_volume"), // sales_volume, revenue
    status: varchar("status", { length: 20 }).notNull().default("planned"), // planned, executed, validated
    rules_text: text("rules_text"), // original rule text
    parsed_rules: jsonb("parsed_rules"), // structured rules from Agent 1
    supplement_info: text("supplement_info"), // supplement text
    candidate_products: jsonb("candidate_products"), // candidate products from Agent 3 plan
    tier_tables: jsonb("tier_tables"), // tier tables from Agent 3 plan
    profit_summary: jsonb("profit_summary"), // profit summary from plan
    sop_plan: jsonb("sop_plan"), // SOP planning steps
    confirmed_products: jsonb("confirmed_products"), // user-confirmed products
    execution_result: jsonb("execution_result"), // execution result from Agent 3 execute
    validation_result: jsonb("validation_result"), // validation result from Agent 4
    store_id: varchar("store_id", { length: 36 }).references(() => stores.id),
    product_count: integer("product_count").default(0), // number of candidate products
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("selection_sessions_platform_idx").on(table.platform),
    index("selection_sessions_status_idx").on(table.status),
    index("selection_sessions_sop_type_idx").on(table.sop_type),
    index("selection_sessions_created_at_idx").on(table.created_at),
    index("selection_sessions_store_id_idx").on(table.store_id),
  ]
);

// Products - internal product catalog
export const products = pgTable(
  "products",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    product_id: varchar("product_id", { length: 32 }).notNull().unique(),
    name: varchar("name", { length: 256 }).notNull(),
    image_url: text("image_url"),
    channels: jsonb("channels").default(sql`'[]'`),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    category: varchar("category", { length: 50 }),
    sku_count: integer("sku_count").default(0),
    price: numeric("price", { precision: 10, scale: 2 }).default("0"),
    cost_price: numeric("cost_price", { precision: 10, scale: 2 }).default("0"),
    positive_review_rate: numeric("positive_review_rate", { precision: 5, scale: 2 }).default("0"),
    channel_price: jsonb("channel_price"),
    metadata: jsonb("metadata"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_products_product_id").on(table.product_id),
    index("idx_products_status").on(table.status),
  ]
);

// Product-Channels relation - which product is sold on which channel
export const productChannels = pgTable(
  "product_channels",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    product_id: varchar("product_id", { length: 36 }).notNull().references(() => products.id, { onDelete: "cascade" }),
    store_id: varchar("store_id", { length: 36 }).notNull().references(() => stores.id, { onDelete: "cascade" }),
    channel_product_id: varchar("channel_product_id", { length: 128 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    listed_at: timestamp("listed_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_product_channels_product").on(table.product_id),
    index("idx_product_channels_store").on(table.store_id),
  ]
);

// Inventory - stock levels per product per channel
export const inventory = pgTable(
  "inventory",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    product_id: varchar("product_id", { length: 36 }).notNull().references(() => products.id, { onDelete: "cascade" }),
    channel_id: varchar("channel_id", { length: 36 }).references(() => productChannels.id, { onDelete: "set null" }),
    available_stock: integer("available_stock").notNull().default(0),
    safety_stock: integer("safety_stock").notNull().default(0),
    allocated_stock: integer("allocated_stock").notNull().default(0),
    locked_stock: integer("locked_stock").notNull().default(0),
    warehouse: varchar("warehouse", { length: 100 }),
    sku_code: varchar("sku_code", { length: 128 }),
    updated_at: timestamp("updated_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_inventory_product").on(table.product_id),
    index("idx_inventory_channel").on(table.channel_id),
  ]
);
