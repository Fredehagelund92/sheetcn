import { describe, expect, it } from "vitest"

import {
  choiceIndex,
  defineColumns,
  editorChoices,
  hasChoiceList,
  parseCell,
  type Column,
} from "../src/index.js"

type Row = {
  status: string | null
  country: string | null
  notes: string | null
  name: string | null
}

const [status, country, notes, name] = defineColumns<Row>((c) => [
  c.select("status", {
    options: [
      { value: "review", label: "Needs review" },
      { value: "open", label: "Open" },
      { value: "shut", label: "Closed" },
      { value: "cafe", label: "Café" },
    ],
  }),
  c.country("country"),
  c.longtext("notes"),
  c.text("name"),
]) as [Column<Row>, Column<Row>, Column<Row>, Column<Row>]

const labels = (column: Column<Row>, search?: string) =>
  editorChoices(column, search).map((c) => c.label)

describe("hasChoiceList", () => {
  it("is true for popup types that list choices", () => {
    expect(hasChoiceList(status)).toBe(true)
    expect(hasChoiceList(country)).toBe(true)
    // Long text is a popup too, but a text area, not a list.
    expect(hasChoiceList(notes)).toBe(false)
    expect(hasChoiceList(name)).toBe(false)
  })
})

describe("editorChoices", () => {
  it("lists every choice in the type's order for no search", () => {
    expect(labels(status)).toEqual(["Needs review", "Open", "Closed", "Café"])
    expect(labels(status, "  ")).toEqual(labels(status))
    const all = editorChoices(country)
    expect(all).toHaveLength(249)
    // Sorted by name in the host's collation; Åland sits among the As or
    // after the Zs depending on the locale.
    const names = all.map((c) => c.label)
    expect(names).toEqual([...names].sort(new Intl.Collator().compare))
    expect(names[0]).toBe("Afghanistan")
    expect(labels(name)).toEqual([])
  })

  it("matches labels and values, ignoring case and accents, starts first", () => {
    expect(labels(status, "e")).toEqual([
      "Needs review",
      "Open",
      "Closed",
      "Café",
    ])
    expect(labels(status, "o")).toEqual(["Open", "Closed"])
    expect(labels(status, "CAFE")).toEqual(["Café"])
    expect(labels(status, "shu")).toEqual(["Closed"])
    expect(labels(status, "x")).toEqual([])
  })

  it("puts the choice the search reads as first", () => {
    // "nor" is Norway's alpha-3 code; "UK" reads as GB.
    expect(labels(country, "nor")[0]).toBe("Norway")
    expect(labels(country, "uk")).toEqual(["United Kingdom", "Ukraine"])
    expect(labels(country, "dk")).toEqual(["Denmark"])
    expect(labels(country, "cote")).toEqual(["Côte d’Ivoire"])
    expect(labels(status, "OPEN")).toEqual(["Open"])
  })

  it("lists labels that read back as their values", () => {
    for (const column of [status, country]) {
      for (const choice of editorChoices(column)) {
        expect(parseCell(column, choice.label)).toEqual({
          ok: true,
          value: choice.value,
        })
      }
    }
  })
})

describe("choiceIndex", () => {
  it("finds a value among the choices", () => {
    expect(choiceIndex(status, "shut")).toBe(2)
    expect(choiceIndex(status, "gone")).toBe(-1)
    expect(choiceIndex(status, null)).toBe(-1)
    const found = editorChoices(country, "nor")
    expect(choiceIndex(country, "NO", found)).toBe(0)
  })
})
