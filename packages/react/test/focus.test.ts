// @vitest-environment jsdom
import { defineColumns } from "@sheetcn/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSheet, useSheetFocusReturn } from "../src/index.js"
import { inAct, renderHook } from "./render.js"

type Item = { id: string; a: string | null; b: string | null }
const columns = defineColumns<Item>((c) => [c.text("a"), c.text("b")])
const rows: Item[] = [
  { id: "r0", a: "x", b: "y" },
  { id: "r1", a: "z", b: "w" },
]

let frames: FrameRequestCallback[] = []
const nextFrame = () => {
  const run = frames
  frames = []
  for (const callback of run) callback(0)
}

// A grid with the cells of the first row, and a control outside it.
function setup() {
  const grid = document.createElement("div")
  grid.tabIndex = -1
  const row = document.createElement("div")
  row.dataset.rowPosition = "0"
  const cells = [0, 1].map((c) => {
    const cell = document.createElement("div")
    cell.dataset.columnIndex = String(c)
    cell.tabIndex = -1
    row.append(cell)
    return cell
  })
  const headerInput = document.createElement("input")
  grid.append(headerInput, row)
  const menuItem = document.createElement("div")
  menuItem.tabIndex = -1
  const toolbarInput = document.createElement("input")
  document.body.replaceChildren(grid, menuItem, toolbarInput)
  const r = renderHook(() => {
    const sheet = useSheet({
      columns,
      getRowId: (row: Item) => row.id,
      defaultData: rows,
      onHeaderChange: () => null,
    })
    useSheetFocusReturn(sheet, { getScrollElement: () => grid })
    return sheet
  }, undefined)
  const sheet = () => r.result.current
  inAct(() =>
    sheet().select({
      anchor: { rowIndex: 0, columnIndex: 1 },
      focus: { rowIndex: 0, columnIndex: 1 },
    })
  )
  return { ...r, sheet, grid, cells, headerInput, menuItem, toolbarInput }
}

describe("useSheetFocusReturn", () => {
  beforeEach(() => {
    frames = []
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback)
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it("gives focus back to the active cell when the column menu closes", () => {
    const g = setup()
    g.cells[1]!.focus()
    inAct(() => g.sheet().openColumnMenu("b"))
    g.menuItem.focus()
    inAct(() => g.sheet().closeColumnMenu())
    // The menu may stay mounted for a frame while it animates out.
    expect(document.activeElement).toBe(g.menuItem)
    nextFrame()
    expect(document.activeElement).toBe(g.cells[1])
  })

  it("gives focus back after a header rename, when focus fell to the page", () => {
    const g = setup()
    inAct(() => g.sheet().editHeader("a"))
    g.headerInput.focus()
    inAct(() => g.sheet().commitHeader())
    g.headerInput.blur()
    nextFrame()
    expect(document.activeElement).toBe(g.cells[1])
  })

  it("keeps focus where the user moved it after the close", () => {
    const g = setup()
    inAct(() => g.sheet().openColumnMenu("b"))
    g.menuItem.focus()
    // A click on a control outside closes the menu, then takes focus.
    inAct(() => g.sheet().closeColumnMenu())
    g.toolbarInput.focus()
    nextFrame()
    expect(document.activeElement).toBe(g.toolbarInput)
  })

  it("waits while the menu hands over to the header editor", () => {
    const g = setup()
    inAct(() => g.sheet().openColumnMenu("a"))
    g.menuItem.focus()
    inAct(() => g.sheet().editHeader("a"))
    g.headerInput.focus()
    nextFrame()
    expect(document.activeElement).toBe(g.headerInput)
    inAct(() => g.sheet().cancelHeader())
    nextFrame()
    expect(document.activeElement).toBe(g.cells[1])
  })

  it("does nothing once the grid is gone", () => {
    const g = setup()
    inAct(() => g.sheet().openColumnMenu("a"))
    g.menuItem.focus()
    inAct(() => g.sheet().closeColumnMenu())
    g.grid.remove()
    nextFrame()
    expect(document.activeElement).toBe(g.menuItem)
  })
})
