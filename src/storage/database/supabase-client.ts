import crypto from "crypto";
import { getSqliteDb, JSON_COLUMNS } from "./sqlite-db";

interface QueryError {
  message: string;
}

interface QueryResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  error: QueryError | null;
  count?: number;
}

interface NestedJoin {
  table: string;
  columns: string[];
  alias: string;
}

type Filter =
  | { type: "eq"; column: string; value: unknown }
  | { type: "in"; column: string; values: unknown[] }
  | { type: "gte"; column: string; value: unknown }
  | { type: "ilike"; column: string; pattern: string };

function newId(): string {
  return crypto.randomUUID();
}

function serializeValue(column: string, value: unknown, table: string): unknown {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const jsonCols = JSON_COLUMNS[table] || [];
  if (jsonCols.includes(column) || typeof value === "object") {
    return JSON.stringify(value);
  }
  return value;
}

function deserializeRow(
  row: Record<string, unknown>,
  table: string
): Record<string, unknown> {
  const jsonCols = JSON_COLUMNS[table] || [];
  const result = { ...row };

  for (const col of jsonCols) {
    const val = result[col];
    if (typeof val === "string" && val.length > 0) {
      try {
        result[col] = JSON.parse(val);
      } catch {
        // keep raw string
      }
    }
  }

  return result;
}

function parseSelect(selectStr: string): {
  columns: string[];
  nestedJoins: NestedJoin[];
} {
  const columns: string[] = [];
  const nestedJoins: NestedJoin[] = [];

  if (selectStr === "*") {
    return { columns: ["*"], nestedJoins };
  }

  let current = "";
  let depth = 0;

  for (let i = 0; i < selectStr.length; i++) {
    const ch = selectStr[i];
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth--;
      current += ch;
    } else if (ch === "," && depth === 0) {
      processToken(current.trim(), columns, nestedJoins);
      current = "";
    } else {
      current += ch;
    }
  }

  if (current.trim()) {
    processToken(current.trim(), columns, nestedJoins);
  }

  return { columns, nestedJoins };
}

function processToken(
  token: string,
  columns: string[],
  nestedJoins: NestedJoin[]
): void {
  const joinMatch = token.match(/^(\w+)\(([^)]+)\)$/);
  if (joinMatch) {
    nestedJoins.push({
      table: joinMatch[1],
      columns: joinMatch[2].split(",").map((c) => c.trim()),
      alias: joinMatch[1],
    });
    return;
  }
  columns.push(token);
}

class QueryBuilder {
  private table: string;
  private operation: "select" | "insert" | "update" | "delete" | "upsert" =
    "select";
  private parsedColumns: string[] = ["*"];
  private nestedJoins: NestedJoin[] = [];
  private filters: Filter[] = [];
  private orderColumn?: string;
  private orderAscending = true;
  private limitValue?: number;
  private offsetValue?: number;
  private insertData?: Record<string, unknown> | Record<string, unknown>[];
  private updateData?: Record<string, unknown>;
  private upsertConflict?: string;
  private countHead = false;
  private returnSingle: "none" | "single" | "maybeSingle" = "none";
  private returnAfterWrite = false;

  constructor(table: string) {
    this.table = table;
  }

  select(
    columns: string = "*",
    options?: { count?: string; head?: boolean }
  ): this {
    if (options?.count === "exact" && options?.head) {
      this.countHead = true;
      return this;
    }

    const parsed = parseSelect(columns);
    this.parsedColumns = parsed.columns;
    this.nestedJoins = parsed.nestedJoins;

    if (
      this.operation === "insert" ||
      this.operation === "update" ||
      this.operation === "upsert"
    ) {
      this.returnAfterWrite = true;
      return this;
    }

    this.operation = "select";
    return this;
  }

  insert(data: Record<string, unknown> | Record<string, unknown>[]): this {
    this.operation = "insert";
    this.insertData = data;
    return this;
  }

  update(data: Record<string, unknown>): this {
    this.operation = "update";
    this.updateData = data;
    return this;
  }

  delete(): this {
    this.operation = "delete";
    return this;
  }

  upsert(
    data: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string }
  ): this {
    this.operation = "upsert";
    this.insertData = data;
    this.upsertConflict = options?.onConflict;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ type: "eq", column, value });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ type: "in", column, values });
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push({ type: "gte", column, value });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ type: "ilike", column, pattern });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orderColumn = column;
    this.orderAscending = options?.ascending !== false;
    return this;
  }

  limit(count: number): this {
    this.limitValue = count;
    return this;
  }

  range(from: number, to: number): this {
    this.offsetValue = from;
    this.limitValue = to - from + 1;
    return this;
  }

  single(): this {
    this.returnSingle = "single";
    return this;
  }

  maybeSingle(): this {
    this.returnSingle = "maybeSingle";
    return this;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private buildWhere(): { sql: string; params: unknown[] } {
    const clauses: string[] = [];
    const params: unknown[] = [];

    for (const filter of this.filters) {
      if (filter.type === "eq") {
        clauses.push(`${filter.column} = ?`);
        params.push(filter.value);
      } else if (filter.type === "gte") {
        clauses.push(`${filter.column} >= ?`);
        params.push(filter.value);
      } else if (filter.type === "ilike") {
        clauses.push(`${filter.column} LIKE ? COLLATE NOCASE`);
        params.push(filter.pattern);
      } else if (filter.type === "in") {
        if (filter.values.length === 0) {
          clauses.push("1 = 0");
        } else {
          clauses.push(
            `${filter.column} IN (${filter.values.map(() => "?").join(", ")})`
          );
          params.push(...filter.values);
        }
      }
    }

    return {
      sql: clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "",
      params,
    };
  }

  private selectClause(): string {
    return this.parsedColumns[0] === "*"
      ? "*"
      : this.parsedColumns.map((c) => `"${c}"`).join(", ");
  }

  private attachNestedJoins(rows: Record<string, unknown>[]): Record<string, unknown>[] {
    if (this.nestedJoins.length === 0) {
      return rows;
    }

    const db = getSqliteDb();

    return rows.map((row) => {
      const enriched = { ...row };

      for (const join of this.nestedJoins) {
        const fkColumn =
          join.table === "stores" && this.table === "product_channels"
            ? "store_id"
            : `${join.table.slice(0, -1)}_id`;

        const fkValue = row[fkColumn];
        if (!fkValue) {
          enriched[join.alias] = null;
          continue;
        }

        const cols =
          join.columns[0] === "*"
            ? "*"
            : join.columns.map((c) => `"${c}"`).join(", ");

        const related = db
          .prepare(`SELECT ${cols} FROM ${join.table} WHERE id = ?`)
          .get(fkValue) as Record<string, unknown> | undefined;

        enriched[join.alias] = related
          ? deserializeRow(related, join.table)
          : null;
      }

      return enriched;
    });
  }

  private prepareInsertRow(rowEntity: Record<string, unknown>): Record<string, unknown> {
    const row: Record<string, unknown> = { ...rowEntity };

    if (!row.id) {
      row.id = newId();
    }
    if (!row.created_at) {
      row.created_at = new Date().toISOString();
    }

    for (const [key, value] of Object.entries(row)) {
      const serialized = serializeValue(key, value, this.table);
      if (serialized !== undefined) {
        row[key] = serialized;
      }
    }

    return row;
  }

  private finalizeRows(rows: Record<string, unknown>[]): QueryResult {
    if (this.returnSingle === "single") {
      if (rows.length === 0) {
        return { data: null, error: { message: "未找到记录" } };
      }
      return { data: rows[0], error: null };
    }
    if (this.returnSingle === "maybeSingle") {
      return { data: rows[0] || null, error: null };
    }
    return { data: rows, error: null };
  }

  private async execute(): Promise<QueryResult> {
    try {
      const db = getSqliteDb();

      if (this.countHead) {
        const { sql, params } = this.buildWhere();
        const result = db
          .prepare(`SELECT COUNT(*) as count FROM ${this.table}${sql}`)
          .get(...params) as { count: number };
        return { data: null, error: null, count: result.count };
      }

      if (this.operation === "select") {
        const { sql: whereSql, params } = this.buildWhere();
        let sql = `SELECT ${this.selectClause()} FROM ${this.table}${whereSql}`;

        if (this.orderColumn) {
          sql += ` ORDER BY ${this.orderColumn} ${this.orderAscending ? "ASC" : "DESC"}`;
        }
        if (this.limitValue !== undefined) {
          sql += ` LIMIT ${this.limitValue}`;
        }
        if (this.offsetValue !== undefined) {
          sql += ` OFFSET ${this.offsetValue}`;
        }

        let rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
        rows = rows.map((row) => deserializeRow(row, this.table));
        rows = this.attachNestedJoins(rows);
        return this.finalizeRows(rows);
      }

      if (this.operation === "insert" || this.operation === "upsert") {
        const items = Array.isArray(this.insertData)
          ? this.insertData
          : [this.insertData || {}];
        const insertedRows: Record<string, unknown>[] = [];

        for (const item of items) {
          const row = this.prepareInsertRow(item);

          if (this.operation === "upsert" && this.upsertConflict) {
            const conflictCols = this.upsertConflict.split(",").map((c) => c.trim());
            const existingWhere = conflictCols.map((c) => `${c} = ?`).join(" AND ");
            const existingParams = conflictCols.map((c) => row[c]);
            const existing = db
              .prepare(`SELECT id FROM ${this.table} WHERE ${existingWhere}`)
              .get(...existingParams) as { id: string } | undefined;

            if (existing) {
              row.id = existing.id;
              row.updated_at = new Date().toISOString();
              const cols = Object.keys(row);
              const setSql = cols.map((c) => `"${c}" = ?`).join(", ");
              db.prepare(`UPDATE ${this.table} SET ${setSql} WHERE id = ?`).run(
                ...cols.map((c) => row[c]),
                row.id
              );
            } else {
              const cols = Object.keys(row);
              db.prepare(
                `INSERT INTO ${this.table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`
              ).run(...cols.map((c) => row[c]));
            }
          } else {
            const cols = Object.keys(row);
            db.prepare(
              `INSERT INTO ${this.table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`
            ).run(...cols.map((c) => row[c]));
          }

          const saved = db
            .prepare(`SELECT * FROM ${this.table} WHERE id = ?`)
            .get(row.id) as Record<string, unknown>;
          insertedRows.push(deserializeRow(saved, this.table));
        }

        if (this.returnAfterWrite) {
          const cols = this.selectClause();
          const filtered = insertedRows.map((row) => {
            if (cols === "*") {
              return row;
            }
            const picked: Record<string, unknown> = {};
            for (const col of this.parsedColumns) {
              picked[col] = row[col];
            }
            return picked;
          });
          return this.finalizeRows(filtered);
        }

        return this.finalizeRows(insertedRows);
      }

      if (this.operation === "update") {
        const data: Record<string, unknown> = { ...this.updateData };
        for (const [key, value] of Object.entries(data)) {
          data[key] = serializeValue(key, value, this.table);
        }

        const setCols = Object.keys(data);
        const setSql = setCols.map((c) => `"${c}" = ?`).join(", ");
        const setValues = setCols.map((c) => data[c]);
        const { sql: whereSql, params: whereParams } = this.buildWhere();

        db.prepare(`UPDATE ${this.table} SET ${setSql}${whereSql}`).run(
          ...setValues,
          ...whereParams
        );

        const rows = db
          .prepare(`SELECT ${this.selectClause()} FROM ${this.table}${whereSql}`)
          .all(...whereParams) as Record<string, unknown>[];

        const deserialized = rows.map((row) => deserializeRow(row, this.table));
        return this.finalizeRows(deserialized);
      }

      if (this.operation === "delete") {
        const { sql: whereSql, params } = this.buildWhere();
        db.prepare(`DELETE FROM ${this.table}${whereSql}`).run(...params);
        return { data: null, error: null };
      }

      return { data: null, error: { message: "未知操作" } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "数据库操作失败";
      return { data: null, error: { message } };
    }
  }
}

class SqliteClient {
  from(table: string): QueryBuilder {
    return new QueryBuilder(table);
  }
}

let clientInstance: SqliteClient | null = null;

export function getSupabaseClient(_token?: string): SqliteClient {
  void _token;
  if (!clientInstance) {
    clientInstance = new SqliteClient();
  }
  getSqliteDb();
  return clientInstance;
}

export function loadEnv(): void {
  try {
    require("dotenv").config();
  } catch {
    // dotenv optional
  }
}
