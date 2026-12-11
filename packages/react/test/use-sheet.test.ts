// @vitest-environment jsdom
import {
  applyChange,
  builtInTypes,
  createTypeRegistry,
  defineColumnType,
  defineColumns,
  type CellRange,
  type Change,
  type KeyInput,
} from "@sheetcn/core"
import { describe, expect, it, vi } from "vitest"

import { useSheet, type Sheet, type UseSheetOptions } from "../src/index.js"
import { inAct, renderHook } from "./render.js"

type Item = {
  id: string
  name: string | null
  price: number | null
  done: boolean | null
  sku: string
}

const columns = defineColumns<Item>((c) => [
  c.text("name", { header: "Name" }),
  c.number("price", { header: "Price" }),
  c.boolean("done", { header: "Done" }),
  c.text("code", { header: "SKU", value: (r) => r.sku }),
])
const getRowId = (r: Item) => r.id

const make = (n: number): Item[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    name: `Item ${i}`,
    price: i * 10,
    done: false,
    sku: `S${i}`,
  }))

function press(key: string, mods: Partial<KeyInput> = {}) {
  return {
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
    preventDefault: vi.fn(),
  }
}

const viewport = { pageRows: 3, pageColumns: 2 }

function setup(options: Partial<UseSheetOptions<Item>> = {}, rows = make(5)) {
  const base: UseSheetOptions<Item> = options.data
    ? { columns, getRowId }
    : { columns, getRowId, defaultData: rows }
  const r = renderHook((o: UseSheetOptions<Item>) => useSheet<Item>(o), {
    ...base,
    ...options,
  })
  const sheet = () => r.result.current
  const key = (k: string, mods: Partial<KeyInput> = {}) => {
    const event = press(k, mods)
    let command = null as ReturnType<Sheet<Item>["handleKeyDown"]>
    inAct(() => {
      command = sheet().handleKeyDown(event, viewport)
    })
    return { command, event }
  }
  const active = () => sheet().getActiveRange()
  const value = (rowId: string, columnId: string) =>
    sheet().store.getValue(rowId, columnId)
  return { ...r, sheet, key, active, value }
}

const at = (rowIndex: number, columnIndex: number) => ({
  rowIndex,
  columnIndex,
})
const one = (r: number, c: number) => ({ anchor: at(r, c), focus: at(r, c) })

describe("useSheet", () => {
  it("returns one stable sheet and starts with the first cell active", () => {
    const { result, rerender, active } = setup()
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
    expect(active()).toEqual(one(0, 0))
    expect(first.getColumnIds()).toEqual(["name", "price", "done", "code"])
  })

  it("puts pinned columns first and starts on the first of them", () => {
    const pinned = defineColumns<Item>((c) => [
      c.text("name"),
      c.number("price", { pin: "start" }),
    ])
    const { sheet, active } = setup({ columns: pinned })
    expect(sheet().getColumnIds()).toEqual(["price", "name"])
    expect(active()).toEqual(one(0, 0))
  })

  it("does not re-render the host for selection changes", () => {
    const { result, key } = setup()
    const renders = result.renders
    key("ArrowDown")
    key("ArrowRight", { shiftKey: true })
    expect(result.renders).toBe(renders)
  })
})

describe("keyboard", () => {
  it("moves, extends, jumps and pages", () => {
    const { key, active } = setup({}, make(10))
    key("ArrowDown")
    expect(active()).toEqual(one(1, 0))
    key("ArrowRight", { shiftKey: true })
    expect(active()).toEqual({ anchor: at(1, 0), focus: at(1, 1) })
    key("PageDown")
    expect(active()).toEqual(one(4, 0))
    key("ArrowDown", { ctrlKey: true })
    expect(active()).toEqual(one(9, 0))
    key("Home", { ctrlKey: true })
    expect(active()).toEqual(one(0, 0))
    key("a", { metaKey: true })
    expect(active()).toEqual({ anchor: at(0, 0), focus: at(9, 3) })
    key("Escape")
    expect(active()).toEqual(one(0, 0))
  })

  it("jumps to the edge of the data, skipping blank cells", () => {
    const rows = make(8).map((r, i) => ({
      ...r,
      name: i === 3 ? null : r.name,
    }))
    const { key, active } = setup({}, rows)
    key("ArrowDown", { ctrlKey: true })
    expect(active()).toEqual(one(2, 0))
    key("ArrowDown", { ctrlKey: true })
    expect(active()).toEqual(one(4, 0))
  })

  it("prevents the default action of the keys it handles, and only those", () => {
    const { key } = setup()
    expect(key("ArrowDown").event.preventDefault).toHaveBeenCalled()
    const ignored = key("c", { ctrlKey: true })
    expect(ignored.command).toBeNull()
    expect(ignored.event.preventDefault).not.toHaveBeenCalled()
    const ime = key("Process")
    expect(ime.command).toMatchObject({ type: "startEdit", composing: true })
    expect(ime.event.preventDefault).not.toHaveBeenCalled()
  })
})

describe("editing", () => {
  it("Enter edits with the value kept, and Enter commits and moves down", () => {
    const { key, sheet, active, value } = setup()
    key("ArrowRight")
    key("Enter")
    expect(sheet().getState().editing).toMatchObject({
      rowId: "r0",
      columnId: "price",
      mode: "edit",
      draft: "0",
    })
    inAct(() => sheet().setDraft("12.5"))
    key("Enter")
    expect(value("r0", "price")).toBe(12.5)
    expect(sheet().getState().editing).toBeNull()
    expect(active()).toEqual(one(1, 1))
  })

  it("typing replaces the value, and arrows commit and move", () => {
    const { key, sheet, value, active } = setup()
    key("Z")
    expect(sheet().getState().editing).toMatchObject({
      mode: "replace",
      draft: "Z",
    })
    key("ArrowRight")
    expect(value("r0", "name")).toBe("Z")
    expect(active()).toEqual(one(0, 1))
  })

  it("keeps the editor open when the draft does not parse", () => {
    const { key, sheet, value } = setup()
    key("ArrowRight")
    key("x")
    key("Enter")
    expect(sheet().getState().editing).toMatchObject({
      draft: "x",
      error: '"x" is not a number',
    })
    expect(value("r0", "price")).toBe(0)
    inAct(() => sheet().setDraft("7"))
    expect(sheet().getState().editing?.error).toBeNull()
    key("Tab")
    expect(value("r0", "price")).toBe(7)
  })

  it("Escape cancels without writing", () => {
    const { key, sheet, value } = setup()
    key("Q")
    key("Escape")
    expect(sheet().getState().editing).toBeNull()
    expect(value("r0", "name")).toBe("Item 0")
  })

  it("toggles booleans instead of editing them", () => {
    const { key, sheet, value } = setup()
    key("ArrowRight")
    key("ArrowRight")
    key(" ")
    expect(value("r0", "done")).toBe(true)
    key("Enter")
    expect(value("r0", "done")).toBe(false)
    expect(sheet().getState().editing).toBeNull()
  })

  it("ignores typing and composition on a boolean cell", () => {
    const { key, sheet, value } = setup()
    key("ArrowRight")
    key("ArrowRight")
    for (const k of ["a", "7", "Dead", "Process"]) {
      const { command, event } = key(k)
      expect(command).toEqual({ type: "ignore" })
      expect(event.preventDefault).toHaveBeenCalled()
      expect(value("r0", "done")).toBe(false)
      expect(sheet().getState().editing).toBeNull()
    }
    key(" ")
    expect(value("r0", "done")).toBe(true)
    key("Enter")
    expect(value("r0", "done")).toBe(false)
  })

  it("refuses read-only cells with a notice", () => {
    const { key, sheet } = setup()
    key("End")
    key("Enter")
    expect(sheet().getState().editing).toBeNull()
    expect(sheet().getState().notice).toBe("SKU is read-only")
  })
})

describe("a registry's types", () => {
  // A type whose cells are not edited in place, and a toggle of its own.
  const stamp = defineColumnType({
    id: "stamp",
    label: "Stamp",
    defaultOptions: {},
    parse: (text) => ({ ok: true, value: text || null }),
    format: (value: string) => value,
    edit: "none",
  })
  const flag = defineColumnType({
    id: "flag",
    label: "Flag",
    defaultOptions: {},
    parse: (text) => ({ ok: true, value: text === "on" }),
    format: (value: boolean) => (value ? "on" : "off"),
    edit: "toggle",
  })
  const types = createTypeRegistry([...builtInTypes, stamp, flag])
  const typed = types.defineColumns<Item>((c) => [
    c.stamp("name"),
    c.flag("done"),
  ])

  it("open no editor on a cell that is not edited in place", () => {
    const { key, sheet, value } = setup({ columns: typed, types })
    for (const k of ["Enter", "a", " "]) {
      expect(key(k).command).toEqual({ type: "ignore" })
    }
    expect(sheet().startEdit()).toBe(false)
    expect(sheet().getState().editing).toBeNull()
    key("Delete")
    expect(value("r0", "name")).toBeNull()
  })

  it("toggle a toggle type of their own", () => {
    const { key, value } = setup({ columns: typed, types })
    key("ArrowRight")
    key(" ")
    expect(value("r0", "done")).toBe(true)
  })

  it("must include the columns' types", () => {
    expect(() => setup({ columns: typed })).toThrow(
      'Column "name" has the type "stamp", which this sheet\'s types do not include'
    )
  })
})

describe("clear, undo and redo", () => {
  it("clears writable cells in one step and undo selects them again", () => {
    const { key, value, active, sheet } = setup()
    key("ArrowDown", { shiftKey: true })
    key("End", { shiftKey: true })
    key("Delete")
    expect(value("r0", "name")).toBeNull()
    expect(value("r1", "price")).toBeNull()
    expect(value("r1", "code")).toBe("S1")
    expect(sheet().getState().notice).toBe("Skipped 2 read-only cells")
    key("ArrowDown", { ctrlKey: true })
    key("z", { ctrlKey: true })
    expect(value("r0", "name")).toBe("Item 0")
    expect(active()).toEqual({ anchor: at(0, 0), focus: at(1, 2) })
    key("z", { ctrlKey: true, shiftKey: true })
    expect(value("r0", "name")).toBeNull()
  })
})

describe("select", () => {
  it("takes a range by ids or by position, and combines ranges by mode", () => {
    const { sheet, active } = setup()
    inAct(() =>
      sheet().select({
        anchorRowId: "r1",
        anchorColumnId: "price",
        focusRowId: "r3",
        focusColumnId: "done",
      })
    )
    expect(active()).toEqual({ anchor: at(1, 1), focus: at(3, 2) })
    inAct(() => sheet().select(one(0, 0), "add"))
    expect(sheet().getSelection()).toHaveLength(2)
    inAct(() => sheet().select(one(2, 2), "exclude"))
    expect(sheet().isSelected(at(2, 2))).toBe(false)
    expect(sheet().isSelected(at(2, 1))).toBe(true)
    // A position outside the grid is ignored.
    inAct(() => sheet().select(one(99, 0)))
    expect(sheet().getSelection()).toHaveLength(3)
  })
})

describe("controlled data and selection", () => {
  it("never changes controlled rows; the app applies each change", () => {
    let data = make(3)
    const changes: Change<Item>[] = []
    const onChange = (change: Change<Item>) => {
      changes.push(change)
      data = applyChange(data, change, { columns, getRowId })
    }
    const r = setup({ data, onChange })
    const before = r.sheet().getRows()
    r.key("x")
    r.key("Enter")
    expect(changes).toHaveLength(1)
    // Not applied until the app renders the new rows.
    expect(r.sheet().getRows()).toBe(before)
    const renders = r.result.renders
    r.rerender({ columns, getRowId, data, onChange })
    expect(r.result.renders).toBe(renders + 1)
    expect(r.value("r0", "name")).toBe("x")
    expect(r.sheet().getRows()[0]?.original.name).toBe("x")
  })

  it("drops an edit whose row went away", () => {
    const onChange = vi.fn()
    const r = setup({ data: make(3), onChange })
    r.key("ArrowDown")
    r.key("x")
    r.rerender({
      columns,
      getRowId,
      data: make(3).filter((row) => row.id !== "r1"),
      onChange,
    })
    r.key("Enter")
    expect(r.sheet().getState().editing).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it("reports selection changes and follows a controlled selection", () => {
    const seen: CellRange[][] = []
    const r = setup({ onSelectionChange: (ranges) => seen.push(ranges) })
    r.key("ArrowDown")
    expect(seen.at(-1)).toEqual([
      {
        anchorRowId: "r1",
        anchorColumnId: "name",
        focusRowId: "r1",
        focusColumnId: "name",
      },
    ])
    expect(r.active()).toEqual(one(1, 0))

    // Controlled: the selection moves only when the app passes it back.
    let selection: CellRange[] = [
      {
        anchorRowId: "r2",
        anchorColumnId: "price",
        focusRowId: "r2",
        focusColumnId: "price",
      },
    ]
    const onSelectionChange = (ranges: CellRange[]) => (selection = ranges)
    const props = () => ({
      columns,
      getRowId,
      defaultData: make(5),
      selection,
      onSelectionChange,
    })
    r.rerender(props())
    expect(r.active()).toEqual(one(2, 1))
    r.key("ArrowDown")
    expect(r.active()).toEqual(one(2, 1))
    r.rerender(props())
    expect(r.active()).toEqual(one(3, 1))
  })
})

describe("the column menu", () => {
  it("opens from the keyboard on whole columns, below the header", () => {
    const { key, sheet } = setup()
    key("ArrowRight")
    // On a cell the key is the browser's, for its own menu.
    expect(key("ContextMenu").command).toBeNull()
    expect(sheet().getState().columnMenu).toBeNull()
    key(" ", { ctrlKey: true })
    const { event } = key("ContextMenu")
    expect(event.preventDefault).toHaveBeenCalled()
    expect(sheet().getState().columnMenu).toEqual({
      columnId: "price",
      anchor: { type: "header" },
    })
    // The menu has the keys; Escape closes it and the selection stays.
    expect(key("ArrowDown").command).toBeNull()
    key("Escape")
    expect(sheet().getState().columnMenu).toBeNull()
    expect(sheet().getActiveRange()).toEqual({
      anchor: at(0, 1),
      focus: at(4, 1),
    })
    key("F10", { shiftKey: true })
    expect(sheet().getState().columnMenu?.columnId).toBe("price")
    inAct(() => sheet().closeColumnMenu())
    key("ArrowDown", { altKey: true })
    expect(sheet().getState().columnMenu?.columnId).toBe("price")
  })

  it("opens for a shown column at a point, after committing an editor", () => {
    const { key, sheet, value } = setup({ defaultView: { hidden: ["done"] } })
    const point = { type: "point", x: 40, y: 12 } as const
    expect(sheet().openColumnMenu("done", point)).toBe(false)
    expect(sheet().openColumnMenu("nope", point)).toBe(false)
    key("x")
    inAct(() => expect(sheet().openColumnMenu("price", point)).toBe(true))
    expect(value("r0", "name")).toBe("x")
    expect(sheet().getState()).toMatchObject({
      editing: null,
      columnMenu: { columnId: "price", anchor: point },
    })
    // An editor that does not commit keeps the menu shut.
    inAct(() => sheet().closeColumnMenu())
    key("ArrowRight")
    key("y")
    inAct(() => expect(sheet().openColumnMenu("name", point)).toBe(false))
    expect(sheet().getState().columnMenu).toBeNull()
  })
})

describe("renaming a header", () => {
  function renaming(onHeaderChange = vi.fn()) {
    let cols = columns
    const r = setup({ onHeaderChange })
    // The app renames the column and passes the columns back.
    onHeaderChange.mockImplementation((id: string, header: string) => {
      cols = cols.map((c) => (c.id === id ? { ...c, header } : c))
      r.rerender({
        columns: cols,
        getRowId,
        defaultData: make(5),
        onHeaderChange,
      })
    })
    return { ...r, onHeaderChange, cols: () => cols }
  }

  it("edits in the header: Enter commits, and the selection stays", () => {
    const r = renaming()
    r.key("ArrowRight")
    r.key("ArrowDown")
    inAct(() => r.sheet().openColumnMenu("price"))
    inAct(() => expect(r.sheet().editHeader("price")).toBe(true))
    expect(r.sheet().getState()).toMatchObject({
      columnMenu: null,
      editingHeader: { columnId: "price", draft: "Price", error: null },
    })
    // Typing is the editor's, not the grid's.
    expect(r.key("a").command).toBeNull()
    expect(r.sheet().getState().editing).toBeNull()
    inAct(() => r.sheet().setHeaderDraft("  Unit price "))
    r.key("Enter")
    expect(r.onHeaderChange).toHaveBeenCalledWith("price", "Unit price")
    expect(r.sheet().getState().editingHeader).toBeNull()
    expect(r.sheet().getColumn("price")?.header).toBe("Unit price")
    expect(r.active()).toEqual(one(1, 1))
    expect(r.value("r1", "price")).toBe(10)
  })

  it("Escape cancels, and an unchanged name calls nothing", () => {
    const r = renaming()
    inAct(() => r.sheet().editHeader("name"))
    inAct(() => r.sheet().setHeaderDraft("Title"))
    r.key("Escape")
    expect(r.sheet().getState().editingHeader).toBeNull()
    inAct(() => r.sheet().editHeader("name"))
    inAct(() => r.sheet().setHeaderDraft(" Name "))
    r.key("Tab")
    expect(r.sheet().getState().editingHeader).toBeNull()
    expect(r.onHeaderChange).not.toHaveBeenCalled()
  })

  it("keeps the editor open on a blank name or an issue from the app", () => {
    const onHeaderChange = vi.fn((_id: string, header: string) =>
      header === "SKU" ? { message: "Another column is called SKU" } : null
    )
    const { key, sheet } = setup({ onHeaderChange })
    inAct(() => sheet().editHeader("name"))
    inAct(() => sheet().setHeaderDraft("   "))
    key("Enter")
    expect(sheet().getState().editingHeader).toMatchObject({
      error: "A column needs a name",
    })
    inAct(() => sheet().setHeaderDraft("SKU"))
    expect(sheet().getState().editingHeader?.error).toBeNull()
    key("Enter")
    expect(sheet().getState().editingHeader?.error).toBe(
      "Another column is called SKU"
    )
    // Nothing else opens while the name does not commit.
    inAct(() => expect(sheet().startEdit()).toBe(false))
    inAct(() => expect(sheet().openColumnMenu("price")).toBe(false))
    inAct(() => sheet().setHeaderDraft("Label"))
    inAct(() => expect(sheet().startEdit()).toBe(true))
    expect(onHeaderChange).toHaveBeenLastCalledWith("name", "Label")
    expect(sheet().getState().editingHeader).toBeNull()
  })

  it("needs onHeaderChange and a shown column, and commits a cell first", () => {
    const plain = setup()
    inAct(() => expect(plain.sheet().editHeader("name")).toBe(false))
    const r = setup({
      onHeaderChange: vi.fn(),
      defaultView: { hidden: ["done"] },
    })
    inAct(() => expect(r.sheet().editHeader("done")).toBe(false))
    r.key("w")
    inAct(() => expect(r.sheet().editHeader("price")).toBe(true))
    expect(r.value("r0", "name")).toBe("w")
    expect(r.sheet().getState().editing).toBeNull()
  })
})

describe("a list editor", () => {
  type Task = { id: string; status: string | null; title: string | null }
  const taskColumns = defineColumns<Task>((c) => [
    c.text("title"),
    c.select("status", {
      options: [
        { value: "todo", label: "To do" },
        { value: "doing", label: "Doing" },
        { value: "done", label: "Done" },
      ],
    }),
  ])
  function tasks() {
    const r = renderHook((o: UseSheetOptions<Task>) => useSheet<Task>(o), {
      columns: taskColumns,
      getRowId: (t: Task) => t.id,
      defaultData: [
        { id: "a", status: "doing", title: "A" },
        { id: "b", status: null, title: "B" },
      ],
    })
    const sheet = () => r.result.current
    const key = (k: string, mods: Partial<KeyInput> = {}) => {
      let command = null as ReturnType<Sheet<Task>["handleKeyDown"]>
      inAct(() => {
        command = sheet().handleKeyDown(press(k, mods), viewport)
      })
      return command
    }
    const editing = () => sheet().getState().editing
    const labels = () =>
      sheet()
        .getEditChoices()
        .map((c) => c.label)
    const value = (id: string) => sheet().store.getValue(id, "status")
    return { sheet, key, editing, labels, value }
  }

  it("opens on Enter with every choice and the value highlighted", () => {
    const t = tasks()
    t.key("ArrowRight")
    expect(t.sheet().getEditChoices()).toEqual([])
    t.key("Enter")
    expect(t.editing()).toMatchObject({ draft: "", choice: 1 })
    expect(t.labels()).toEqual(["To do", "Doing", "Done"])
    t.key("ArrowDown")
    t.key("ArrowDown")
    expect(t.editing()?.choice).toBe(2)
    t.key("Enter")
    expect(t.value("a")).toBe("done")
    // On an empty cell nothing is highlighted, and Enter keeps it empty.
    t.key("Enter")
    expect(t.editing()).toMatchObject({ rowId: "b", choice: -1 })
    t.key("ArrowUp")
    expect(t.editing()?.choice).toBe(0)
    t.key("Escape")
    expect(t.value("b")).toBeNull()
  })

  it("searches as it is typed, and picks the first match", () => {
    const t = tasks()
    t.key("ArrowRight")
    t.key("d")
    expect(t.editing()).toMatchObject({
      mode: "replace",
      draft: "d",
      choice: 0,
    })
    expect(t.labels()).toEqual(["Doing", "Done", "To do"])
    inAct(() => t.sheet().setDraft("don"))
    expect(t.labels()).toEqual(["Done"])
    t.key("Tab")
    expect(t.value("a")).toBe("done")
    expect(t.sheet().getActiveRange()?.anchor).toEqual(at(0, 1))
  })

  it("commits the draft when nothing is highlighted", () => {
    const t = tasks()
    t.key("ArrowRight")
    t.key("x")
    expect(t.editing()).toMatchObject({ choice: -1 })
    expect(t.labels()).toEqual([])
    t.key("ArrowDown")
    t.key("Enter")
    expect(t.editing()?.error).toBe('"x" is not one of the options')
    // A cleared search clears the cell.
    inAct(() => t.sheet().setDraft(""))
    expect(t.editing()?.choice).toBe(-1)
    t.key("Enter")
    expect(t.value("a")).toBeNull()
  })

  it("highlights a choice by position, within the list", () => {
    const t = tasks()
    t.key("ArrowRight")
    t.key("Enter")
    inAct(() => t.sheet().setEditChoice(0))
    expect(t.editing()?.choice).toBe(0)
    inAct(() => t.sheet().setEditChoice(9))
    expect(t.editing()?.choice).toBe(2)
    inAct(() => t.sheet().commitEdit())
    expect(t.value("a")).toBe("done")
    // Other editors have no choices.
    t.key("ArrowLeft")
    t.key("Enter")
    expect(t.editing()).toMatchObject({ draft: "A", choice: -1 })
    expect(t.key("ArrowDown")).toBeNull()
  })
})

describe("one-cell commits", () => {
  it("rebuild only the changed TanStack row", () => {
    const { key, sheet } = setup({}, make(50))
    const before = sheet().getRows().slice()
    key("x")
    key("Enter")
    const after = sheet().getRows()
    expect(after[0]).not.toBe(before[0])
    expect(after.slice(1).every((row, i) => row === before[i + 1])).toBe(true)
  })
})
