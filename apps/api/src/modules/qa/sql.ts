/** Small helper for building parameterised WHERE clauses. Values never enter the SQL text. */
export class SqlBuilder {
  readonly params: unknown[] = [];
  private readonly conditions: string[] = [];

  /** Registers a value and returns its placeholder ($1, $2, ...). */
  param(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  where(condition: string): this {
    this.conditions.push(condition);
    return this;
  }

  get whereSql(): string {
    return this.conditions.length ? `WHERE ${this.conditions.join(' AND ')}` : '';
  }
}

/** Escapes LIKE wildcards in user search text. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Inclusive date range on a timestamptz column, in UTC days. */
export function dateRange(sql: SqlBuilder, column: string, from?: string, to?: string) {
  if (from) sql.where(`${column} >= ${sql.param(from)}::date`);
  if (to) sql.where(`${column} < (${sql.param(to)}::date + 1)`);
}

export const isUniqueViolation = (err: unknown, constraint?: string) => {
  const e = err as { code?: string; constraint?: string };
  return e.code === '23505' && (!constraint || e.constraint === constraint);
};
