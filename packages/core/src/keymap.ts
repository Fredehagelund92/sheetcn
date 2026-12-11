import type { Direction, Navigation } from "./selection.js"
import type { EditHint } from "./type-def.js"

/**
 * How a cell is being edited, as in spreadsheets:
 * - "replace": started by typing. The typed text replaces the value, and the
 *   arrow keys commit and move.
 * - "edit": started with Enter, F2 or a double click. The value is kept, and
 *   the arrow keys move the caret.
 *
 * F2 switches between the two.
 */
export type EditMode = "replace" | "edit"

/** What a key press asks the sheet to do. */
export type SheetCommand =
  | Navigation
  | {
      type: "startEdit"
      mode: EditMode
      /** Text that replaces the value ("replace" mode). */
      text?: string
      /**
       * An input method is composing. The editor opens empty and the key's
       * default action must run, so the composition continues in the editor.
       */
      composing?: boolean
    }
  | { type: "setEditMode"; mode: EditMode }
  /** Moves the highlight of a list editor up or down its choices. */
  | { type: "moveChoice"; direction: "up" | "down" }
  /** Commits the editor, then moves the active cell one step (or stays). */
  | { type: "commitEdit"; move: Direction | null }
  | { type: "cancelEdit" }
  /** Flips a cell whose type toggles (a boolean), which has no editor. */
  | { type: "toggle" }
  /** A key the sheet swallows without doing anything (typing on a toggle cell). */
  | { type: "ignore" }
  /** Empties the selected cells. */
  | { type: "clear" }
  | { type: "undo" }
  | { type: "redo" }
  /** Drops a cut that is waiting for a paste; nothing is cleared. */
  | { type: "cancelCut" }
  /** Opens the column menu of the active cell's column, below its header. */
  | { type: "openColumnMenu" }
  | { type: "closeColumnMenu" }
  /** Commits the name typed into a header. */
  | { type: "commitHeader" }
  | { type: "cancelHeader" }

/** The fields of a keyboard event the map reads. A DOM `KeyboardEvent` fits. */
export type KeyInput = {
  key: string
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing?: boolean
}

/** The state of the sheet that decides what a key does. */
export type KeyContext = {
  /** The editor's mode, or null when no cell is being edited. */
  editing: EditMode | null
  /** How the active cell's type is edited (its `edit`). Default: "text". */
  activeEdit?: EditHint | null
  /** A cut is waiting for a paste. Escape cancels it. */
  cutPending?: boolean
  /**
   * The open editor is a list to pick from (see `hasChoiceList`): Up and
   * Down move through its choices.
   */
  choiceList?: boolean
  /**
   * The active range is whole columns, as a click on a header selects: the
   * keys that open a column menu apply.
   */
  columnSelected?: boolean
  /** A header's name is being edited. */
  editingHeader?: boolean
  /** The column menu is open. It has the keys, except Escape. */
  columnMenu?: boolean
}

const ARROWS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
}

const graphemes = new Intl.Segmenter()

/**
 * True for a key that types one character (named keys such as "Enter" or
 * "F5" are words). Ctrl and Cmd shortcuts are not typing, except Ctrl+Alt,
 * which is how some keyboard layouts report AltGr.
 */
function isTyping(e: KeyInput): boolean {
  const segments = graphemes.segment(e.key)[Symbol.iterator]()
  if (segments.next().done || !segments.next().done) return false
  if (e.metaKey) return false
  return !e.ctrlKey || e.altKey
}

/**
 * Maps a key press to a sheet command, or null when the sheet should leave
 * the key alone (the browser or the editor handles it). Ctrl and Cmd are both
 * treated as the shortcut modifier. Copy, cut and paste are not keys here:
 * they arrive as clipboard events.
 *
 * The conventions: Enter edits the active cell (and, while editing, commits
 * and moves down); Escape cancels an edit, then a pending cut, then collapses
 * the selection to the active cell. On whole columns, the ContextMenu key,
 * Shift+F10 and Alt+Down open the column menu. While a header's name is
 * edited, Enter and Tab commit it and Escape cancels; while the column menu
 * is open, only Escape is the sheet's, and closes it.
 */
export function keyToCommand(
  e: KeyInput,
  context: KeyContext
): SheetCommand | null {
  if (context.columnMenu) {
    return e.key === "Escape" ? { type: "closeColumnMenu" } : null
  }
  if (context.editingHeader) return headerKey(e)
  if (!context.editing) return gridKey(e, context)
  if (context.choiceList && !e.altKey && !e.metaKey && !e.ctrlKey) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (e.shiftKey || e.isComposing) return null
      return {
        type: "moveChoice",
        direction: e.key === "ArrowDown" ? "down" : "up",
      }
    }
  }
  return editingKey(e, context.editing)
}

function headerKey(e: KeyInput): SheetCommand | null {
  if (e.isComposing || e.key === "Process") return null
  if (e.key === "Escape") return { type: "cancelHeader" }
  if ((e.key === "Enter" || e.key === "Tab") && !e.metaKey && !e.ctrlKey) {
    return e.altKey ? null : { type: "commitHeader" }
  }
  return null
}

function editingKey(e: KeyInput, mode: EditMode): SheetCommand | null {
  if (e.isComposing || e.key === "Process") return null
  const mod = e.metaKey || e.ctrlKey
  switch (e.key) {
    case "Escape":
      return { type: "cancelEdit" }
    case "Enter":
      if (mod || e.altKey) return null
      return { type: "commitEdit", move: e.shiftKey ? "up" : "down" }
    case "Tab":
      if (mod || e.altKey) return null
      return { type: "commitEdit", move: e.shiftKey ? "left" : "right" }
    case "F2":
      return { type: "setEditMode", mode: mode === "edit" ? "replace" : "edit" }
  }
  const direction = ARROWS[e.key]
  if (direction && mode === "replace" && !mod && !e.altKey && !e.shiftKey) {
    return { type: "commitEdit", move: direction }
  }
  return null
}

function gridKey(e: KeyInput, context: KeyContext): SheetCommand | null {
  const edit = context.activeEdit ?? "text"
  const toggle = edit === "toggle"
  // No text editor opens on a toggle cell or one that is not edited in place.
  const noEditor = toggle || edit === "none"
  if (e.isComposing || e.key === "Process" || e.key === "Dead") {
    if (noEditor) return { type: "ignore" }
    return { type: "startEdit", mode: "replace", text: "", composing: true }
  }
  const mod = e.metaKey || e.ctrlKey
  const extend = e.shiftKey

  const direction = ARROWS[e.key]
  if (direction) {
    if (e.altKey) {
      const menu = direction === "down" && !mod && !extend
      return menu && context.columnSelected ? { type: "openColumnMenu" } : null
    }
    return { type: mod ? "jump" : "move", direction, extend }
  }

  switch (e.key) {
    case "ContextMenu":
      return context.columnSelected ? { type: "openColumnMenu" } : null
    case "F10":
      if (!e.shiftKey || mod || e.altKey || !context.columnSelected) return null
      return { type: "openColumnMenu" }
    case "Tab":
      if (mod || e.altKey) return null
      return {
        type: "move",
        direction: e.shiftKey ? "left" : "right",
        extend: false,
      }
    case "Enter":
      if (mod || e.altKey) return null
      if (e.shiftKey) return { type: "move", direction: "up", extend: false }
      if (toggle) return { type: "toggle" }
      if (noEditor) return { type: "ignore" }
      return { type: "startEdit", mode: "edit" }
    case "F2":
      if (mod || e.altKey || e.shiftKey || noEditor) return null
      return { type: "startEdit", mode: "edit" }
    case "Escape":
      return context.cutPending ? { type: "cancelCut" } : { type: "collapse" }
    case "Delete":
    case "Backspace":
      if (mod || e.altKey) return null
      return { type: "clear" }
    case "Home":
      return { type: mod ? "gridStart" : "rowStart", extend }
    case "End":
      return { type: mod ? "gridEnd" : "rowEnd", extend }
    case "PageUp":
    case "PageDown": {
      const forward = e.key === "PageDown"
      if (mod) return null
      const direction: Direction = e.altKey
        ? forward
          ? "right"
          : "left"
        : forward
          ? "down"
          : "up"
      return { type: "page", direction, extend }
    }
    case " ":
      if (e.shiftKey && !mod) return { type: "selectRows" }
      if (mod && !e.shiftKey && !e.altKey) return { type: "selectColumns" }
      if (toggle && !e.altKey) return { type: "toggle" }
      break
  }

  if (mod && !e.altKey) {
    switch (e.key.toLowerCase()) {
      case "a":
        return e.shiftKey ? null : { type: "selectAll" }
      case "z":
        return { type: e.shiftKey ? "redo" : "undo" }
      case "y":
        return e.shiftKey ? null : { type: "redo" }
    }
    return null
  }

  if (isTyping(e)) {
    if (noEditor) return { type: "ignore" }
    return { type: "startEdit", mode: "replace", text: e.key }
  }
  return null
}
