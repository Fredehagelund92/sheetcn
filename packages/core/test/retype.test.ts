import fc from "fast-check"
import { describe, expect, it } from "vitest"

import {
  builtInTypes,
  createTypeRegistry,
  defineColumns,
  formatCell,
  retype,
  toColumnSpec,
  type CellValue,
  type Column,
  type ColumnSpec,
} from "../src/index.js"

type Row = Record<string, CellValue>
const types = createTypeRegistry(builtInTypes)

const retyped = (
  from: Column<Row>,
  spec: Partial<ColumnSpec>,
  values: CellValue[]
) =>
  retype(values, from, types.fromSpec<Row>({ ...toColumnSpec(from), ...spec }))

const [text, number, boolean, select] = defineColumns<Row>((c) => [
  c.text("t", { value: (r) => r.t as string }),
  c.number("n", { value: (r) => r.n as number }),
  c.boolean("b", { value: (r) => r.b as boolean }),
  c.select("s", {
    value: (r) => r.s as string,
    options: [
      { value: "g", label: "Gold" },
      { value: "s", label: "Silver" },
    ],
  }),
]) as [Column<Row>, Column<Row>, Column<Row>, Column<Row>]

describe("retype", () => {
  it("reads each value as the new type, and says which do not read", () => {
    const result = retyped(text, { type: "number" }, [
      "12",
      "1,234.5",
      "twelve",
      null,
      "",
    ])
    expect(result).toEqual([
      { value: 12, issue: null },
      { value: 1234.5, issue: null },
      { value: null, issue: { message: '"twelve" is not a number' } },
      { value: null, issue: null },
      { value: null, issue: null },
    ])
    expect(result.filter((r) => r.issue)).toHaveLength(1)
  })

  it("formats with the old type: a select's label, a boolean's word", () => {
    expect(
      retyped(select, { type: "text", typeOptions: {} }, ["g", "s"])
    ).toEqual([
      { value: "Gold", issue: null },
      { value: "Silver", issue: null },
    ])
    expect(retyped(boolean, { type: "text" }, [true, false])).toEqual([
      { value: "TRUE", issue: null },
      { value: "FALSE", issue: null },
    ])
    expect(retyped(number, { type: "percent" }, [12.5])).toEqual([
      { value: 0.125, issue: null },
    ])
  })

  it("reads text into a select's options, flagging the rest", () => {
    const result = retyped(
      text,
      {
        type: "select",
        typeOptions: {
          options: [
            { value: "g", label: "Gold" },
            { value: "b", label: "Bronze" },
          ],
        },
      },
      ["gold", "Bronze", "Tin"]
    )
    expect(result).toEqual([
      { value: "g", issue: null },
      { value: "b", issue: null },
      { value: null, issue: { message: '"Tin" is not one of the options' } },
    ])
  })

  it("checks the value with the new type", () => {
    const result = retyped(
      number,
      { type: "percent", typeOptions: { max: 1 } },
      [50, 150]
    )
    expect(result[0]).toEqual({ value: 0.5, issue: null })
    expect(result[1]?.value).toBe(1.5)
    expect(result[1]?.issue).not.toBeNull()
  })

  it("keeps every value when the type does not change", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.constant(null),
            fc.double({ noNaN: true, noDefaultInfinity: true })
          )
        ),
        (values) => {
          const same = retyped(number, {}, values)
          expect(same.map((r) => r.value)).toEqual(
            values.map((v) => (Object.is(v, -0) ? 0 : v))
          )
          expect(same.every((r) => r.issue === null)).toBe(true)
        }
      )
    )
    expect(formatCell(number, 3)).toBe("3")
  })
})
