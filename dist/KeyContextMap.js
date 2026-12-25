import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useContext, useId, useMemo, useState } from "react";
import { displaySequence, displayStroke, usesKeyPosition } from "./display.js";
import { WorkbenchContext } from "./workbench-context.js";
import { buildKeyContextMap, filterKeyContextMap, keyContextActions, } from "./workbench-model.js";
const SHADOW_LABELS = {
    blockedByModal: "blocked by the open menu or dialog",
    lowerContextLayer: "behind the active part of the app",
    lowerRank: "lower priority",
};
/**
 * Inverse view of the bindings: each bound input as a tree root, branching into every declared
 * context scenario and the action the stack resolver selects there. Chord prefixes nest their
 * continuations.
 */
export function KeyContextMap({ bindings, scenarios, actions }) {
    const filterId = useId();
    const [query, setQuery] = useState("");
    const [onlyVarying, setOnlyVarying] = useState(false);
    const tree = useMemo(() => buildKeyContextMap(bindings, scenarios), [bindings, scenarios]);
    const titleOf = useCallback((action) => actions.get(action)?.title ?? action, [actions]);
    const visible = useMemo(() => filterKeyContextMap(tree, { query, onlyVarying, titleOf }), [tree, query, onlyVarying, titleOf]);
    const filtering = query.trim().length > 0;
    return (_jsxs("section", { className: "ib-keymap", "aria-labelledby": "ib-keymap-title", children: [_jsxs("div", { className: "ib-section-heading", children: [_jsxs("div", { children: [_jsx("h2", { id: "ib-keymap-title", children: "Which keys are taken" }), _jsx("p", { children: "Open a shortcut to see what it does in each part of the app." })] }), _jsxs("span", { children: [visible.length, " of ", tree.length, " shortcut", tree.length === 1 ? "" : "s"] })] }), _jsxs("div", { className: "ib-keymap-toolbar", children: [_jsxs("label", { htmlFor: filterId, children: ["Find a key or action", _jsx("input", { id: filterId, type: "search", value: query, placeholder: "Ctrl+F, Escape, search\u2026", onChange: (event) => setQuery(event.target.value) })] }), _jsxs("label", { className: "ib-keymap-toggle", children: [_jsx("input", { type: "checkbox", checked: onlyVarying, onChange: (event) => setOnlyVarying(event.target.checked) }), "Only shortcuts that change with the part of the app"] })] }), visible.length === 0 ? (_jsx("p", { className: "ib-keymap-empty", children: "No shortcut matches." })) : (_jsx("ul", { className: "ib-keymap-tree", "aria-label": "Shortcuts by context", children: visible.map((node) => (_jsx(KeyContextNodeView, { node: node, open: filtering, titleOf: titleOf }, `${node.id}:${filtering}`))) }))] }));
}
function KeyContextNodeView({ node, open, titleOf, }) {
    const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
    const last = node.sequence.at(-1);
    const label = node.sequence.length > 1 && last
        ? `then ${displayStroke(last, layoutLabels)}`
        : displaySequence(node.sequence, layoutLabels);
    return (_jsx("li", { className: "ib-keymap-node", children: _jsxs("details", { open: open, children: [_jsxs("summary", { children: [_jsx("kbd", { children: label }), _jsxs("span", { className: "ib-keymap-summary", children: [summarize(node, titleOf), usesKeyPosition(node.sequence) ? " · matched by key position" : ""] })] }), node.branches.length > 0 && (_jsx("ul", { className: "ib-keymap-branches", "aria-label": `${displaySequence(node.sequence, layoutLabels)} by context`, children: node.branches.map((branch) => (_jsx(BranchView, { branch: branch, titleOf: titleOf }, branch.scenarioId))) })), node.children.length > 0 && (_jsx("ul", { className: "ib-keymap-tree ib-keymap-children", "aria-label": "Next keys", children: node.children.map((child) => (_jsx(KeyContextNodeView, { node: child, open: open, titleOf: titleOf }, child.id))) }))] }) }));
}
function BranchView({ branch, titleOf, }) {
    const { outcome } = branch;
    return (_jsxs("li", { className: `ib-keymap-branch is-${outcome.kind}`, children: [_jsx("span", { className: "ib-keymap-context", children: branch.scenarioLabel }), _jsx("span", { className: "ib-keymap-arrow", "aria-hidden": "true", children: "\u2192" }), _jsxs("span", { className: "ib-keymap-outcome", children: [outcome.kind === "action" && _jsx("strong", { children: titleOf(outcome.action) }), outcome.kind === "ambiguous" && (_jsxs("strong", { children: ["Conflict: ", outcome.actions.map(titleOf).join(", ")] })), outcome.kind === "chord" && (_jsxs("strong", { children: ["Waits for the next key", outcome.exactActions.length > 0
                                ? `, otherwise ${outcome.exactActions.map(titleOf).join(", ")}`
                                : ""] })), outcome.kind === "none" && _jsx("span", { children: "Nothing" }), branch.shadowed.length > 0 && (_jsxs("small", { children: ["Not here:", " ", branch.shadowed
                                .map((entry) => `${titleOf(entry.action)} (${SHADOW_LABELS[entry.reason]})`)
                                .join(", ")] }))] })] }));
}
function summarize(node, titleOf) {
    if (node.branches.length === 0) {
        return "Never reached: the first key does something else";
    }
    const actions = keyContextActions(node);
    if (actions.length > 0) {
        return actions.map(titleOf).join(", ");
    }
    return node.children.length > 0
        ? `First key for ${[...new Set(node.children.flatMap(keyContextActions))].map(titleOf).join(", ")}`
        : "Does nothing in these parts of the app";
}
