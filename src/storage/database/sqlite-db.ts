import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";

let dbInstance: DatabaseSync | null = null;

export function getSqliteDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const dbPath =
    process.env.SQLITE_DB_PATH || path.join(process.cwd(), "data", "local.db");

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  dbInstance = new DatabaseSync(dbPath);
  dbInstance.exec("PRAGMA journal_mode = WAL;");
  dbInstance.exec("PRAGMA foreign_keys = ON;");
  initSchema(dbInstance);

  return dbInstance;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS health_check (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      store_name TEXT NOT NULL,
      store_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      category TEXT,
      rating TEXT,
      monthly_sales INTEGER DEFAULT 0,
      product_count INTEGER DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT,
      UNIQUE(platform, store_id)
    );
    CREATE INDEX IF NOT EXISTS stores_platform_idx ON stores(platform);
    CREATE INDEX IF NOT EXISTS stores_status_idx ON stores(status);

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      rules_text TEXT NOT NULL,
      parsed_rules TEXT,
      checklist TEXT,
      risk_points TEXT,
      human_confirm_items TEXT,
      suggestions TEXT,
      backend_config TEXT,
      store_id TEXT REFERENCES stores(id),
      start_date TEXT,
      end_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS activities_platform_idx ON activities(platform);
    CREATE INDEX IF NOT EXISTS activities_status_idx ON activities(status);

    CREATE TABLE IF NOT EXISTS store_metrics (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id),
      metric_date TEXT NOT NULL,
      sales_amount TEXT DEFAULT '0',
      order_count INTEGER DEFAULT 0,
      visitor_count INTEGER DEFAULT 0,
      conversion_rate TEXT DEFAULT '0',
      refund_rate TEXT DEFAULT '0',
      avg_order_value TEXT DEFAULT '0',
      lead_count INTEGER DEFAULT 0,
      lead_conversion_rate TEXT DEFAULT '0',
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS store_metrics_store_id_idx ON store_metrics(store_id);
    CREATE INDEX IF NOT EXISTS store_metrics_date_idx ON store_metrics(metric_date);

    CREATE TABLE IF NOT EXISTS activity_metrics (
      id TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES activities(id),
      store_id TEXT NOT NULL REFERENCES stores(id),
      metric_date TEXT NOT NULL,
      gmv TEXT DEFAULT '0',
      order_count INTEGER DEFAULT 0,
      sku_count INTEGER DEFAULT 0,
      avg_discount TEXT DEFAULT '0',
      stock_sufficient_rate TEXT DEFAULT '0',
      rejected_sku_count INTEGER DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS activity_metrics_activity_id_idx ON activity_metrics(activity_id);

    CREATE TABLE IF NOT EXISTS selection_sessions (
      id TEXT PRIMARY KEY,
      name TEXT,
      platform TEXT NOT NULL,
      sop_type TEXT NOT NULL DEFAULT 'sales_volume',
      status TEXT NOT NULL DEFAULT 'planned',
      rules_text TEXT,
      parsed_rules TEXT,
      supplement_info TEXT,
      candidate_products TEXT,
      tier_tables TEXT,
      profit_summary TEXT,
      sop_plan TEXT,
      confirmed_products TEXT,
      execution_result TEXT,
      validation_result TEXT,
      store_id TEXT REFERENCES stores(id),
      product_count INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS selection_sessions_platform_idx ON selection_sessions(platform);
    CREATE INDEX IF NOT EXISTS selection_sessions_created_at_idx ON selection_sessions(created_at);

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      image_url TEXT,
      channels TEXT DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      category TEXT,
      sku_count INTEGER DEFAULT 0,
      price TEXT DEFAULT '0',
      cost_price TEXT DEFAULT '0',
      positive_review_rate TEXT DEFAULT '0',
      channel_price TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

    CREATE TABLE IF NOT EXISTS product_channels (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      channel_product_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      listed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(product_id, store_id)
    );
    CREATE INDEX IF NOT EXISTS idx_product_channels_product ON product_channels(product_id);

    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      channel_id TEXT REFERENCES product_channels(id) ON DELETE SET NULL,
      available_stock INTEGER NOT NULL DEFAULT 0,
      safety_stock INTEGER NOT NULL DEFAULT 0,
      allocated_stock INTEGER NOT NULL DEFAULT 0,
      locked_stock INTEGER NOT NULL DEFAULT 0,
      warehouse TEXT,
      sku_code TEXT,
      updated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory(product_id);
  `);
}

export const JSON_COLUMNS: Record<string, string[]> = {
  stores: ["metadata"],
  activities: [
    "parsed_rules",
    "checklist",
    "risk_points",
    "human_confirm_items",
    "suggestions",
    "backend_config",
  ],
  store_metrics: ["metadata"],
  activity_metrics: ["metadata"],
  selection_sessions: [
    "parsed_rules",
    "candidate_products",
    "tier_tables",
    "profit_summary",
    "sop_plan",
    "confirmed_products",
    "execution_result",
    "validation_result",
  ],
  products: ["channels", "channel_price", "metadata"],
};
