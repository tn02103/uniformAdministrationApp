"use client";

import { Table as BootstrapTable } from "react-bootstrap";
import { TableRow } from "./TableRow";
import { TableProps } from "./TableTypes";

/**
 * Generic data table with responsive columns and per-row actions.
 *
 * @param noDataText - Shown in a single full-width row when `data` is empty.
 */
export const Table = <T extends object>({
    children,
    data,
    columns,
    rowActions = [],
    mobileActionBreakpoint,
    getRowId,
    noDataText,
}: TableProps<T>) => {
    const columnCount = (columns?.length ?? 0) + (rowActions.length > 0 ? 1 : 0);
    return (
        <div className="overflow-auto">
            <BootstrapTable striped hover >
                <thead className="topoffset-nav sticky-top bg-white">
                    <tr>
                        {columns?.map((column) => (
                            <th key={String(column.key)} className={`${column.visibleBreakpoint ? `d-none d-${column.visibleBreakpoint}-table-cell` : ""}`}>
                                {column.label}
                            </th>
                        ))}
                        {rowActions.length > 0 && <th></th>}
                    </tr>
                </thead>
                <tbody>
                    {data.map((row) => (
                        <TableRow
                            key={getRowId(row)}
                            row={row}
                            columns={columns ?? []}
                            rowActions={rowActions}
                            getRowId={getRowId}
                            mobileActionBreakpoint={mobileActionBreakpoint}
                        />
                    ))}
                    {data.length === 0 && noDataText && (
                        <tr data-testid="div_noData">
                            <td colSpan={Math.max(columnCount, 1)} className="text-center text-secondary fst-italic">
                                {noDataText}
                            </td>
                        </tr>
                    )}
                </tbody>
                {children}
            </BootstrapTable>
        </div>
    )
}