import { parseCell, resolveColumnType } from "./cells.js"
import { fold } from "./column-types/shared.js"
import type { CellChoice } from "./type-def.js"
import type { CellValue, Column } from "./types.js"

// What a list editor needs: the choices a column's type offers, and the ones
// a search matches.

type Folded = {
  choices: readonly CellChoice[]
  /** Each choice's label and value, folded for search. */
  words: readonly string[]
}

// Per column object; columns are immutable, so this is a cache.
const foldedChoices = new WeakMap<object, Folded>()

function folded<Row>(column: Column<Row>): Folded {
  let entry = foldedChoices.get(column)
  if (!entry) {
    const { def, prepared } = resolveColumnType(column)
    const choices = def.choices?.(prepared) ?? []
    const words = choices.map((c) =>
      fold(typeof c.value === "string" ? `${c.label}\n${c.value}` : c.label)
    )
    entry = { choices, words }
    foldedChoices.set(column, entry)
  }
  return entry
}

/**
 * Whether the column's cells are edited by picking from a list: its type is
 * edited in a popup (`edit: "popup"`) and lists `choices`, as a select and a
 * country do.
 */
export function hasChoiceList<Row>(column: Column<Row>): boolean {
  const { def } = resolveColumnType(column)
  return def.edit === "popup" && def.choices !== undefined
}

/**
 * The choices a list editor shows for a search. First the choice the search
 * reads as (through the column's parse, so "nor" finds Norway by its code
 * and "UK" the United Kingdom), then every choice whose label or value
 * holds the search, ignoring case and accents: those that start with it,
 * then the rest, each in the type's order. An empty search lists them all.
 * A type without `choices` lists none.
 */
export function editorChoices<Row>(
  column: Column<Row>,
  search = ""
): readonly CellChoice[] {
  const { choices, words } = folded(column)
  const query = fold(search.trim())
  if (query === "") return choices
  const parsed = parseCell(column, search)
  const read = parsed.ok ? choiceIndex(column, parsed.value, choices) : -1
  const starts: CellChoice[] = read < 0 ? [] : [choices[read] as CellChoice]
  const holds: CellChoice[] = []
  words.forEach((text, i) => {
    const at = text.indexOf(query)
    if (at < 0 || i === read) return
    const choice = choices[i] as CellChoice
    // At the start of the label or of the value, which follows a line break.
    if (at === 0 || text[at - 1] === "\n") starts.push(choice)
    else holds.push(choice)
  })
  return [...starts, ...holds]
}

/** The position of a value among the column's choices, or -1. */
export function choiceIndex<Row>(
  column: Column<Row>,
  value: CellValue,
  choices: readonly CellChoice[] = folded(column).choices
): number {
  return value === null ? -1 : choices.findIndex((c) => c.value === value)
}
