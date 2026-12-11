import { describe, expect, it } from "vitest"

import {
  builtInTypes,
  createTypeRegistry,
  defineColumnType,
  typePickerGroups,
} from "../src/index.js"

const ids = (groups: ReturnType<typeof typePickerGroups>) =>
  groups.map((g) => [g.label, g.types.map((t) => t.id)])

describe("typePickerGroups", () => {
  it("lists a registry's types by group, in a fixed group order", () => {
    expect(ids(typePickerGroups(createTypeRegistry(builtInTypes)))).toEqual([
      ["Text", ["text", "longtext"]],
      ["Number", ["number", "percent", "money"]],
      ["Date", ["date"]],
      ["Choice", ["select", "boolean", "country"]],
      ["Link", ["email", "url", "domain", "phone"]],
      ["Other", ["identifier"]],
    ])
  })

  it("offers some types, leaves empty groups out, and puts no group in Other", () => {
    const rating = defineColumnType({
      id: "rating",
      label: "Rating",
      defaultOptions: {},
      parse: (text) => ({ ok: true, value: text ? Number(text) : null }),
      format: (v: number) => String(v),
    })
    const types = createTypeRegistry([...builtInTypes, rating])
    const offered = types.definitions.filter((d) =>
      ["number", "text", "rating"].includes(d.id)
    )
    expect(ids(typePickerGroups(offered))).toEqual([
      ["Text", ["text"]],
      ["Number", ["number"]],
      ["Other", ["rating"]],
    ])
    expect(typePickerGroups([])).toEqual([])
  })
})
