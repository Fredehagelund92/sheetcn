import type { RowData } from "@tanstack/react-table"
import { useEffect, useRef } from "react"

import { useSheetState } from "./hooks.js"
import { focusActiveCell } from "./pointer.js"
import type { Sheet, SheetState } from "./sheet.js"

export type SheetFocusReturnOptions = {
  /** The grid's scroll element, which holds the cells. */
  getScrollElement: () => HTMLElement | null
}

// The column menu and the header editor take DOM focus from the grid.
const takesFocus = (s: SheetState) =>
  s.columnMenu !== null || s.editingHeader !== null

/**
 * Gives DOM focus back to the active cell when the column menu or a header
 * editor closes, so the keyboard carries on in the grid. It waits a frame
 * for focus to settle, and leaves it where it is when it moved somewhere new
 * after the close: a control the user clicked, or a popover a menu item
 * opened. Focus left on the closed menu or editor, on the page or in the
 * grid comes back.
 *
 * Tell the menu not to move focus itself when it closes (Base UI:
 * `finalFocus={false}`), or point its final focus at the active cell.
 */
export function useSheetFocusReturn<Row extends RowData>(
  sheet: Sheet<Row>,
  options: SheetFocusReturnOptions
): void {
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  })
  const open = useSheetState(sheet, takesFocus)
  useEffect(() => {
    if (!open) return
    // The element that last had focus while open: the menu's item or the
    // header's editor, which is where focus stays when they close.
    let last = document.activeElement
    const track = () => {
      if (takesFocus(sheet.getState())) last = document.activeElement
    }
    document.addEventListener("focusin", track)
    return () => {
      document.removeEventListener("focusin", track)
      requestAnimationFrame(() => {
        const grid = optionsRef.current.getScrollElement()
        if (!grid?.isConnected || takesFocus(sheet.getState())) return
        const current = document.activeElement
        if (
          current === null ||
          current === document.body ||
          current === last ||
          !current.isConnected ||
          grid.contains(current)
        ) {
          focusActiveCell(sheet, grid)
        }
      })
    }
  }, [open, sheet])
}
