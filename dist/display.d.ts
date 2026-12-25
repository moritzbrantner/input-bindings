import { type InputStroke, type WhenExpr } from "@moritzbrantner/input-bindings";
/** How a stroke reads on screen: "Ctrl+F" and "W" rather than "Ctrl+f" and "[KeyW]". */
export declare function displayStroke(stroke: InputStroke, layoutLabels?: ReadonlyMap<string, string>): string;
export declare function displaySequence(sequence: readonly InputStroke[], layoutLabels?: ReadonlyMap<string, string>): string;
export declare function usesKeyPosition(sequence: readonly InputStroke[]): boolean;
/** "editorFocused" becomes "Editor focused". */
export declare function contextLabel(id: string): string;
export declare function whenLabel(expression: WhenExpr | undefined): string;
