import { Paths, Get } from "type-fest";
import { ActionButtonVariants } from "../Buttons/ActionButton";

export type TableDataKeys<T extends object> = Extract<Paths<T>, string>;
export type TableDataValue<T extends object, K extends TableDataKeys<T>> = Get<T, K>;

export type TableColumn<T extends object, K extends TableDataKeys<T>> = {
    key: K;
    label: string;
    render?: (value: TableDataValue<T, K>, row: T) => React.ReactNode;
    dataType?: "date" | "datetime";
    visibleBreakpoint?: "xs" | "sm" | "md" | "lg" | "xl" | "xxl";
};

export type TableColumns<T extends object> = {
    [K in TableDataKeys<T>]: TableColumn<T, K>
}[TableDataKeys<T>];

export type RowAction<T extends object> = {
    actionKey: ActionButtonVariants;
    onClick: (row: T) => void;
    label: string;
    /** Optional predicate; when it returns false the action is not rendered for that row. */
    isVisible?: (row: T) => boolean;
};
export type TableRowActions<T extends object> = RowAction<T>[];

export type TableProps<T extends object> = {
    children?: React.ReactNode;
    data: T[];
    columns?: TableColumns<T>[];
    rowActions?: TableRowActions<T>;
    mobileActionBreakpoint?: "xs" | "sm" | "md" | "lg" | "xl" | "xxl";
    getRowId: (row: T) => string;
    /** Text shown in a single full-width row when `data` is empty. No row is rendered if omitted. */
    noDataText?: string;
}
export type TableRowProps<T extends object> = {
    row: T;
    columns: TableColumns<T>[];
    rowActions: TableRowActions<T>;
    getRowId: (row: T) => string;
    mobileActionBreakpoint?: "xs" | "sm" | "md" | "lg" | "xl" | "xxl";
};

