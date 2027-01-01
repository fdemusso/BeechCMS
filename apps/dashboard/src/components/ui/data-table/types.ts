// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type * as React from "react"
import type {
  ColumnDef,
  ColumnFiltersState,
  ColumnSizingState,
  GroupingState,
  RowSelectionState,
  SortingState,
  VisibilityState,
} from "@tanstack/react-table"
import type { TableDensity } from "@/lib/density"

export const DEFAULT_PAGE_SIZE = 10
export const CELL_CLICK_DELAY_MS = 200
/** Altezza riga condivisa da tutte le tabelle dell'app — riusala per coerenza dimensionale. */
export const ROW_HEIGHT_PX = 48

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  /** Stable id of a row. Defaults to the row's string `id` field, then its index. */
  getRowId?: (row: TData) => string
  initialHiddenColumns?: string[]
  /**
   * Calcolo styling per riga eseguito una volta sola e poi riusato per tutte le celle.
   * Se presente, ha priorità su `getRowClassName` / `getCellClassName`.
   */
  getRowStyles?: (row: TData) => {
    rowClassName?: string
    cellClassNameByColumnId?: Record<string, string | undefined>
  }
  /** Classi extra per la riga (esclude group header rows). */
  getRowClassName?: (row: TData) => string | undefined
  /** Classi extra per una cella specifica (esclude group header rows). */
  getCellClassName?: (row: TData, columnId: string) => string | undefined
  /**
   * Se fornito, abilita il menu contestuale (tasto destro) sulle celle della riga.
   * La funzione deve rendere SOLO gli items del menu (content interno).
   */
  renderRowContextMenuContent?: (row: TData, columnId: string) => React.ReactNode
  /**
   * Se fornito, abilita il menu contestuale (tasto destro) sulle intestazioni di colonna.
   * Rende SOLO gli items; ritorna null per non mostrare il menu su quella colonna.
   */
  renderHeaderContextMenuContent?: (columnId: string) => React.ReactNode
  /** Colonne escluse dal menu contestuale (default: select, actions). */
  rowContextMenuExcludedColumnIds?: string[]
  /** Selezione righe controllata dall'esterno (chiavi: rowId). */
  rowSelection?: RowSelectionState
  /** Callback quando cambia la selezione righe (in modalità controllata). */
  onRowSelectionChange?: (next: RowSelectionState) => void
  /** Filtro globale (ricerca) controllato dall'esterno. Se non fornito, usa stato interno. */
  globalFilter?: string
  onGlobalFilterChange?: (value: string) => void
  /** Stato di ordinamento controllato dall'esterno (opzionale). */
  sorting?: SortingState
  /** Callback quando cambia l'ordinamento (usata in modalità controllata). */
  onSortingChange?: (sorting: SortingState) => void
  /** Filtri per-colonna controllati dall'esterno (opzionale). */
  columnFilters?: ColumnFiltersState
  /** Callback quando cambiano i filtri per-colonna (usata in modalità controllata). */
  onColumnFiltersChange?: (filters: ColumnFiltersState) => void
  /** Visibilità colonne controllata dall'esterno (opzionale). */
  columnVisibility?: VisibilityState
  /** Callback quando cambia la visibilità delle colonne (in modalità controllata). */
  onColumnVisibilityChange?: (visibility: VisibilityState) => void
  /** Numero di righe per pagina controllato dall'esterno (opzionale). */
  /** Where the closed groups are remembered (localStorage). Without it they last until the table unmounts. */
  collapsedGroupsStorageKey?: string
  pageSize?: number
  /** Callback quando cambia il numero di righe per pagina (in modalità controllata). */
  onPageSizeChange?: (size: number) => void
  /** Indice pagina controllato dall'esterno (0-based). */
  pageIndex?: number
  /** Callback quando cambia la pagina corrente (0-based). */
  onPageIndexChange?: (index: number) => void
  /** Numero totale pagine (richiesto in manualPagination). */
  pageCount?: number
  /** Numero totale righe server-side (per testo "x di y selezionate"). */
  totalRows?: number
  /** Modalità paginazione server-side. */
  manualPagination?: boolean
  /** Modalità ordinamento server-side. */
  manualSorting?: boolean
  /** Modalità filtro server-side. */
  manualFiltering?: boolean
  /** Contenuto custom quando la tabella non ha righe (sostituisce "Nessun risultato."). */
  emptyState?: React.ReactNode
  /**
   * Stato di raggruppamento controllato dall'esterno.
   * Quando non vuoto, la tabella passa in modalità virtual scroll
   * e la paginazione viene disabilitata.
   */
  grouping?: GroupingState
  /** Callback quando cambia il raggruppamento. */
  onGroupingChange?: (grouping: GroupingState) => void
  /** Callback opzionale al doppio click su una riga. */
  onRowDoubleClick?: (row: TData) => void
  /** Delete/Backspace con righe selezionate (anche su altre pagine). Assente = scorciatoia disattivata. */
  onDeleteRows?: (rowIds: string[]) => void
  /** Abilita il ridimensionamento colonne (default: false). */
  enableColumnResizing?: boolean
  /** Larghezze colonne controllate dall'esterno (opzionale). */
  columnSizing?: ColumnSizingState
  /** Callback al cambio larghezze colonne (modalità controllata). */
  onColumnSizingChange?: (sizing: ColumnSizingState) => void
  /** Ordine colonne (id) controllato dall'esterno; ids mancanti seguono nell'ordine di default. */
  columnOrder?: string[]
  /** Se presente (o con columnOrder) abilita il drag orizzontale delle intestazioni. */
  onColumnOrderChange?: (order: string[]) => void
  /** Densità righe (default: "normal"). */
  density?: TableDensity
  /** Drops the footer (page controls and selection counter) for lists that load more rows on their own. */
  hideFooter?: boolean
  /**
   * Extra attributes for a data row (drag source, drop target, click). Spread after the table's own handlers, so a
   * handler given here replaces the table's for that row. Feature-agnostic: the table never reads them.
   */
  getRowProps?: (row: TData) => React.HTMLAttributes<HTMLTableRowElement> | undefined
  /** Single-click activation of a cell value (e.g. click-to-copy). Receives the cell element so callers can read what it displays. Feature-agnostic. */
  onCellActivate?: (columnId: string, row: TData, cell: HTMLElement) => void
  /** Column ids that must NOT trigger onCellActivate (interactive columns). */
  cellActivateExcludedColumnIds?: string[]
}
