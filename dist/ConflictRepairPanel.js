import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { planConflictRepairs, } from "@moritzbrantner/input-bindings";
import { useContext, useMemo } from "react";
import { contextLabel, displaySequence, whenLabel } from "./display.js";
import { WorkbenchContext } from "./workbench-context.js";
import { assessConflictsInScenarios, triageConflicts, } from "./workbench-model.js";
const NO_SCENARIOS = [];
export function ConflictRepairPanel({ bindings, conflicts, actions, scenarios = NO_SCENARIOS, onApplyRepair, }) {
    const declaredScenarios = useContext(WorkbenchContext)?.declaredScenarios ?? null;
    const { attention, settled } = useMemo(() => triageConflicts(bindings, conflicts, declaredScenarios), [bindings, conflicts, declaredScenarios]);
    return (_jsxs("section", { className: "ib-conflict-workbench", "aria-labelledby": "ib-conflict-workbench-title", children: [_jsxs("div", { className: "ib-section-heading", children: [_jsx("h2", { id: "ib-conflict-workbench-title", children: "Conflict review" }), _jsx("span", { children: attention.length === 0 ? "Nothing to settle" : `${attention.length} to settle` })] }), _jsx("p", { className: "ib-reference-help", children: "A conflict means one shortcut could trigger two actions at the same moment. Nothing changes until you pick an option." }), attention.length > 0 ? (_jsx(ConflictCards, { bindings: bindings, conflicts: attention, actions: actions, scenarios: scenarios, onApplyRepair: onApplyRepair })) : (_jsxs("div", { className: "ib-conflict-empty", children: [_jsx("strong", { children: "No conflicts to settle." }), _jsx("span", { children: "Every shortcut triggers one clear action." })] })), settled.length > 0 && (_jsxs("details", { className: "ib-conflict-settled", children: [_jsxs("summary", { children: [settled.length, " shared shortcut", settled.length === 1 ? " that already works" : "s that already work"] }), _jsx("p", { className: "ib-reference-help", children: "These actions use the same keys, but the app can tell which one you mean. You can still separate them." }), _jsx(ConflictCards, { bindings: bindings, conflicts: settled, actions: actions, scenarios: scenarios, onApplyRepair: onApplyRepair })] }))] }));
}
function ConflictCards({ bindings, conflicts, actions, scenarios, onApplyRepair, }) {
    const bindingById = useMemo(() => new Map(bindings.map((binding) => [binding.id, binding])), [bindings]);
    const plans = useMemo(() => conflicts.map((conflict) => planConflictRepairs(bindings, conflict)), [bindings, conflicts]);
    const scenarioEvidence = useMemo(() => assessConflictsInScenarios(bindings, conflicts, scenarios), [bindings, conflicts, scenarios]);
    return (_jsx("div", { className: "ib-conflict-cards", children: plans.map((plan, planIndex) => {
            const left = bindingById.get(plan.conflict.leftBindingId);
            const right = bindingById.get(plan.conflict.rightBindingId);
            return (_jsxs("article", { className: `ib-conflict-card is-${plan.disposition}`, children: [_jsx("header", { children: _jsxs("div", { children: [_jsx("span", { className: "ib-conflict-disposition", children: dispositionLabel(plan.disposition) }), _jsx("strong", { children: dispositionTitle(plan.disposition) })] }) }), _jsx("p", { children: dispositionExplanation(plan.disposition) }), plan.conflict.witnessContexts?.length ? (_jsxs("p", { className: "ib-conflict-witness", children: ["Overlap when: ", plan.conflict.witnessContexts.map(contextLabel).join(" + ")] })) : null, _jsxs("div", { className: "ib-conflict-pair", children: [_jsx(BindingSummary, { binding: left, actions: actions }), _jsx("span", { "aria-hidden": "true", children: "\u2194" }), _jsx(BindingSummary, { binding: right, actions: actions })] }), _jsx(ScenarioEvidence, { assessments: scenarioEvidence[planIndex] ?? [] }), _jsx("div", { className: "ib-repair-actions", "aria-label": "Conflict repair options", children: plan.repairs.map((repair, index) => {
                            if (repair.kind === "keep") {
                                return (_jsxs("div", { className: "ib-repair-keep", children: [_jsx("strong", { children: keepLabel(repair.reason) }), _jsx("span", { children: "Nothing to change." })] }, `keep:${repair.reason}:${index}`));
                            }
                            const label = repairLabel(repair, bindingById, actions);
                            return (_jsxs("button", { type: "button", onClick: () => onApplyRepair(repair, label), children: [_jsx("strong", { children: label }), _jsx("span", { children: repairDescription(repair, bindingById, actions) })] }, `${repair.kind}:${repair.bindingId}:${index}`));
                        }) })] }, `${plan.conflict.kind}:${plan.conflict.leftBindingId}:${plan.conflict.rightBindingId}`));
        }) }));
}
function ScenarioEvidence({ assessments }) {
    if (assessments.length === 0) {
        return null;
    }
    const observed = assessments.filter((assessment) => assessment.outcome !== "notSimultaneouslyActive");
    if (observed.length === 0) {
        return (_jsxs("div", { className: "ib-scenario-evidence", children: [_jsx("strong", { children: "Where both apply" }), _jsx("span", { children: "Nowhere: these two are never active at the same time in this app." })] }));
    }
    return (_jsxs("div", { className: "ib-scenario-evidence", children: [_jsx("strong", { children: "Where both apply" }), _jsx("ul", { children: observed.map((assessment) => (_jsxs("li", { children: [_jsx("span", { children: assessment.scenarioLabel }), _jsx("strong", { children: scenarioOutcomeLabel(assessment.outcome) })] }, assessment.scenarioId))) })] }));
}
function scenarioOutcomeLabel(outcome) {
    switch (outcome) {
        case "notSimultaneouslyActive":
            return "not active together";
        case "orderedByStack":
            return "the one in front wins";
        case "orderedByRank":
            return "one has priority";
        case "ambiguous":
            return "neither wins";
        case "chordWait":
            return "waits for the next key";
    }
}
function BindingSummary({ binding, actions, }) {
    const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
    if (!binding) {
        return (_jsx("div", { className: "ib-conflict-binding", children: _jsx("strong", { children: "Missing binding" }) }));
    }
    return (_jsxs("div", { className: "ib-conflict-binding", children: [_jsx("strong", { children: actions.get(binding.action)?.title ?? binding.action }), _jsx("kbd", { children: displaySequence(binding.sequence, layoutLabels) }), _jsx("span", { children: whenLabel(binding.when) }), (binding.priority ?? 0) !== 0 && _jsxs("small", { children: ["Priority ", binding.priority] })] }));
}
function dispositionLabel(disposition) {
    switch (disposition) {
        case "redundant":
            return "Duplicate";
        case "ambiguous":
            return "Same shortcut";
        case "orderedOverride":
            return "Already settled";
        case "chordPrefix":
            return "Shared first key";
        case "potential":
            return "Possible conflict";
    }
}
function dispositionTitle(disposition) {
    switch (disposition) {
        case "redundant":
            return "The same action has this shortcut twice";
        case "ambiguous":
            return "Two actions share this shortcut";
        case "orderedOverride":
            return "One of the two already has priority";
        case "chordPrefix":
            return "One shortcut starts with the other";
        case "potential":
            return "These two may overlap";
    }
}
function dispositionExplanation(disposition) {
    switch (disposition) {
        case "redundant":
            return "It works either way. You can remove one to keep the list tidy.";
        case "ambiguous":
            return "Neither has priority over the other. If both apply and neither is in front, the shortcut does nothing.";
        case "orderedOverride":
            return "The more specific or higher-priority action runs. Keep that, or separate the two.";
        case "chordPrefix":
            return "After the shorter one, the app waits briefly in case you press the next key. Separate or unbind one if you do not want that delay.";
        case "potential":
            return "Their conditions are too complex to check every combination. Separate or unbind one to be sure.";
    }
}
function keepLabel(reason) {
    return reason === "existingPrecedence" ? "Keep it as it is" : "Keep both";
}
function repairLabel(repair, bindings, actions) {
    const title = actionTitle(repair.bindingId, bindings, actions);
    switch (repair.kind) {
        case "unbind":
            return `Unbind ${title}`;
        case "prefer":
            return `Prefer ${title}`;
        case "narrowContext":
            return `Separate ${title} by context`;
    }
}
function repairDescription(repair, bindings, actions) {
    switch (repair.kind) {
        case "unbind":
            return "Take this shortcut away from the action.";
        case "prefer":
            return "This action runs when both apply.";
        case "narrowContext":
            return `Keep it, except while ${actionTitle(repair.againstBindingId, bindings, actions)} applies.`;
    }
}
function actionTitle(bindingId, bindings, actions) {
    const binding = bindings.get(bindingId);
    return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
}
