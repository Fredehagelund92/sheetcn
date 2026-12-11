import { formatCell, parseCell, resolveColumnType } from "./cells.js"
import type { CellValue, Column, Issue } from "./types.js"

/** A value after a change of type: the new value, or why it does not read. */
export type RetypedValue = {
  /** The value in the new type; null when it does not read, or was empty. */
  value: CellValue
  /** Why the value does not read in the new type, or is not valid there. */
  issue: Issue | null
}

/**
 * What a column's values become when its type changes, before anything is
 * changed: each value is formatted by `from` (the column as it is) and
 * parsed by `to` (the column with its new type and options), then checked
 * by the new type. An app can count the issues and say "12 values would not
 * read as Number" before it commits. Empty values stay empty, with no issue.
 *
 * The check is the type's own; a column's `validate` needs its row, and is
 * left out. The result has one entry per value, in order.
 *
 * ```ts
 * const values = rows.map((row) => getCellValue(column, row))
 * const next = types.fromSpec({ ...toColumnSpec(column), type: "number" })
 * const result = retype(values, column, next)
 * const unread = result.filter((r) => r.issue).length
 * ```
 */
export function retype<Row>(
  values: readonly CellValue[],
  from: Column<Row>,
  to: Column<Row>
): RetypedValue[] {
  const { def, prepared } = resolveColumnType(to)
  return values.map((value) => {
    if (value === null) return { value: null, issue: null }
    const parsed = parseCell(to, formatCell(from, value))
    if (!parsed.ok) return { value: null, issue: { message: parsed.error } }
    const next = parsed.value
    if (next === null) return { value: null, issue: null }
    return {
      value: next,
      issue: def.validate?.(next, prepared, undefined) ?? null,
    }
  })
}
