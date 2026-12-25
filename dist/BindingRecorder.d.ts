import { type ActionDefinition, type Binding, type Conflict, type KeyStroke, type WhenExpr } from "@moritzbrantner/input-bindings";
export declare function BindingRecorder({ title, initialSequence, allBindings, allConflicts, actions, actionId, existingBinding, when, layoutLabels, onSave, onCancel, }: {
    title: string;
    initialSequence: readonly KeyStroke[];
    allBindings: readonly Binding[];
    allConflicts: readonly Conflict[];
    actions: ReadonlyMap<string, ActionDefinition>;
    actionId?: string;
    existingBinding?: Binding | undefined;
    /** Where a new binding applies; an existing binding keeps its own. */
    when?: WhenExpr | undefined;
    layoutLabels?: ReadonlyMap<string, string> | undefined;
    /** `replacedBindingIds` are clashing bindings the user chose to give up for this one. */
    onSave: (sequence: KeyStroke[], replacedBindingIds: readonly string[]) => void;
    onCancel: () => void;
}): import("react").JSX.Element;
