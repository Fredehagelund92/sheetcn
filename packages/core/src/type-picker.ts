import type { TypeRegistry } from "./registry.js"
import type { AnyColumnTypeDef, TypeGroup } from "./type-def.js"

/** One group of a type picker: its words and its types. */
export type TypePickerGroup = {
  group: TypeGroup
  /** The group's name for people, such as "Number". */
  label: string
  types: readonly AnyColumnTypeDef[]
}

const GROUPS: readonly (readonly [TypeGroup, string])[] = [
  ["text", "Text"],
  ["number", "Number"],
  ["date", "Date"],
  ["choice", "Choice"],
  ["link", "Link"],
  ["other", "Other"],
]

/**
 * The types a type picker lists, by `group`: text, number, date, choice,
 * link, then other (and types with no group), each in the order given.
 * Groups with no types are left out. Pass a registry, or a list of
 * definitions to offer some of its types. A view draws the picker, with each
 * type's `label` and an icon of its own by type id.
 */
export function typePickerGroups(
  types: TypeRegistry | readonly AnyColumnTypeDef[]
): TypePickerGroup[] {
  const defs = "definitions" in types ? types.definitions : types
  return GROUPS.map(([group, label]) => ({
    group,
    label,
    types: defs.filter((d) => (d.group ?? "other") === group),
  })).filter((g) => g.types.length > 0)
}
