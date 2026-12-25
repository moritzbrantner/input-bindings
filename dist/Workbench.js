import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { applyConflictRepair, compileActionRegistry, explainResolutionWithContextStack, validateCompiledRegistry, } from "@moritzbrantner/input-bindings";
import { keyboardEventToStroke } from "@moritzbrantner/input-bindings-web";
import { useContext, useEffect, useMemo, useRef, useState, } from "react";
import { ConflictRepairPanel } from "./ConflictRepairPanel.js";
import { displaySequence } from "./display.js";
import { KeyboardView, KeybindingEditor } from "./index.js";
import { KeyContextMap } from "./KeyContextMap.js";
import { createStarterMobileControlsOverlay, MobileControlsView, } from "./MobileControlsView.js";
import { profileFromBindings } from "./model.js";
import { ResolutionInspector } from "./ResolutionInspector.js";
import { useKeyboardLayoutLabels } from "./useKeyboardLayoutLabels.js";
import { WorkbenchContext } from "./workbench-context.js";
import { bindingsForScenario, deriveContextScenarios, scenarioContextFacts, triageConflicts, } from "./workbench-model.js";
export { buildKeyContextMap, filterKeyContextMap, keyContextActions, keyContextVaries, } from "./workbench-model.js";
export { KeyContextMap } from "./KeyContextMap.js";
export { createStarterMobileControlsOverlay, MobileControlsView } from "./MobileControlsView.js";
export { MobileControlsRuntimeSurface } from "./MobileControlsRuntimeSurface.js";
const DEFAULT_SCENARIO = {
    id: "global",
    label: "Global",
    activeContexts: [],
    stack: [],
    defaultKeyboardMode: "logical",
};
const DEFAULT_MOBILE_OVERLAY = createStarterMobileControlsOverlay();
const COMPACT_PRESENTATION_QUERY = "(max-width: 620px)";
export function InputBindingsWorkbench({ registry, profile, onProfileChange, contextScenarios, title = "Controls", description = "Change, check and try your shortcuts.", initialView = "bindings", initialMode, initialPresentation, mobileOverlay = DEFAULT_MOBILE_OVERLAY, mobileAnalogActions, onMobileOverlayChange, onMobileActionInput, onMobileAnalogInput, mobileGestureRuntime, className, }) {
    const compiledRegistry = useMemo(() => compileActionRegistry(registry), [registry]);
    const report = useMemo(() => validateCompiledRegistry(compiledRegistry, profile), [compiledRegistry, profile]);
    const effectiveBindings = report.effectiveBindings;
    const actionById = useMemo(() => new Map(registry.actions.map((action) => [action.id, action])), [registry]);
    const bindingById = useMemo(() => new Map(effectiveBindings.map((binding) => [binding.id, binding])), [effectiveBindings]);
    const scenarios = useMemo(() => contextScenarios && contextScenarios.length > 0
        ? contextScenarios.map((scenario) => cloneScenario(scenario))
        : deriveContextScenarios(effectiveBindings), [contextScenarios, effectiveBindings]);
    const layoutLabels = useKeyboardLayoutLabels();
    const workbench = useMemo(() => ({
        declaredScenarios: contextScenarios && contextScenarios.length > 0 ? contextScenarios : null,
        layoutLabels,
    }), [contextScenarios, layoutLabels]);
    const openConflicts = useMemo(() => triageConflicts(effectiveBindings, report.conflicts, workbench.declaredScenarios).attention, [effectiveBindings, report.conflicts, workbench.declaredScenarios]);
    const [repaired, setRepaired] = useState(null);
    const repairedRef = useRef(null);
    const [mode, setMode] = useState(initialMode ?? modeForView(initialView));
    const [presentation, setPresentation] = useState(initialPresentation ?? (initialView === "keyboard" ? "keyboard" : "list"));
    const compactLayout = useCompactControlsLayout();
    const touchControlsAvailable = useTouchControlsAvailability();
    const visibleMode = mode;
    const visiblePresentation = presentation;
    const [scenarioId, setScenarioId] = useState(() => scenarios[0]?.id ?? DEFAULT_SCENARIO.id);
    const scenario = scenarios.find((candidate) => candidate.id === scenarioId) ?? scenarios[0] ?? DEFAULT_SCENARIO;
    const [keyboardMode, setKeyboardMode] = useState(scenario.defaultKeyboardMode ?? "logical");
    useEffect(() => {
        if (!scenarios.some((candidate) => candidate.id === scenarioId)) {
            setScenarioId(scenarios[0]?.id ?? DEFAULT_SCENARIO.id);
        }
    }, [scenarioId, scenarios]);
    useEffect(() => {
        setKeyboardMode(scenario.defaultKeyboardMode ?? "logical");
    }, [scenario.id, scenario.defaultKeyboardMode]);
    const activeBindings = useMemo(() => bindingsForScenario(effectiveBindings, scenario), [effectiveBindings, scenario]);
    const activeContexts = useMemo(() => scenarioContextFacts(scenario), [scenario]);
    const applyRepair = (repair, label) => {
        const bindings = applyConflictRepair(effectiveBindings, repair);
        setRepaired({ label, before: profile });
        onProfileChange(profileFromBindings(registry, bindings, profile.id));
        // The pressed option disappears with its conflict, so keep the keyboard user in place.
        queueMicrotask(() => repairedRef.current?.focus());
    };
    const changeMode = (next) => {
        setRepaired(null);
        setMode(next);
    };
    return (_jsx(WorkbenchContext, { value: workbench, children: _jsxs("section", { className: ["ib-workbench", className].filter(Boolean).join(" "), children: [_jsxs("header", { className: "ib-workbench-header", children: [_jsxs("div", { children: [_jsx("h1", { children: title }), _jsx("p", { children: description }), _jsxs("p", { className: "ib-workbench-summary", children: [registry.actions.length, " actions \u00B7 ", effectiveBindings.length, " shortcuts \u00B7", " ", openConflicts.length, " conflict", openConflicts.length === 1 ? "" : "s"] })] }), _jsx(WorkbenchTabs, { mode: visibleMode, compact: compactLayout, conflictCount: openConflicts.length, onChange: changeMode })] }), visibleMode === "shortcuts" && (_jsxs("div", { id: "ib-workbench-panel-shortcuts", role: "tabpanel", "aria-labelledby": "ib-workbench-tab-shortcuts", className: "ib-workbench-panel", children: [_jsx(PresentationToolbar, { presentation: visiblePresentation, touchControlsAvailable: touchControlsAvailable, onChange: setPresentation }), visiblePresentation === "mobile" ? (_jsx(MobileControlsView, { registry: registry, overlay: mobileOverlay, analogActions: mobileAnalogActions, onOverlayChange: onMobileOverlayChange, onActionInput: onMobileActionInput, onAnalogInput: onMobileAnalogInput, gestureRuntime: mobileGestureRuntime })) : (_jsx(KeybindingEditor, { registry: registry, profile: profile, onProfileChange: onProfileChange, compiledRegistry: compiledRegistry, presentation: visiblePresentation }))] })), visibleMode === "conflicts" && (_jsxs("div", { id: "ib-workbench-panel-conflicts", role: "tabpanel", "aria-labelledby": "ib-workbench-tab-conflicts", className: "ib-workbench-panel", children: [_jsx("div", { ref: repairedRef, tabIndex: -1, role: "status", className: repaired ? "ib-notice" : "ib-visually-hidden", children: repaired && (_jsxs(_Fragment, { children: [_jsxs("span", { children: ["Done: ", repaired.label, "."] }), _jsx("button", { type: "button", onClick: () => {
                                            onProfileChange(repaired.before);
                                            setRepaired(null);
                                            queueMicrotask(() => repairedRef.current?.focus());
                                        }, children: "Undo" })] })) }), _jsx(ConflictRepairPanel, { bindings: effectiveBindings, conflicts: report.conflicts, actions: actionById, scenarios: scenarios, onApplyRepair: applyRepair })] })), visibleMode === "keymap" && (_jsx("div", { id: "ib-workbench-panel-keymap", role: "tabpanel", "aria-labelledby": "ib-workbench-tab-keymap", className: "ib-workbench-panel", children: _jsx(KeyContextMap, { bindings: effectiveBindings, scenarios: scenarios, actions: actionById }) })), visibleMode === "preview" && (_jsxs("div", { id: "ib-workbench-panel-preview", role: "tabpanel", "aria-labelledby": "ib-workbench-tab-preview", className: "ib-workbench-panel", children: [_jsx(ScenarioToolbar, { scenarios: scenarios, scenario: scenario, onScenarioChange: setScenarioId, keyboardMode: keyboardMode, onKeyboardModeChange: setKeyboardMode }), _jsx(PreviewMode, { bindings: effectiveBindings, activeBindings: activeBindings, actions: actionById, bindingById: bindingById, conflicts: openConflicts, activeContexts: activeContexts, scenario: scenario, keyboardMode: keyboardMode })] }))] }) }));
}
function WorkbenchTabs({ mode, compact, conflictCount, onChange, }) {
    const tabs = [
        {
            id: "shortcuts",
            label: compact ? "Bindings" : "Shortcuts",
            description: "See and change every shortcut.",
        },
        {
            id: "conflicts",
            label: "Conflicts",
            description: "Settle shortcuts that two actions share.",
        },
        {
            id: "keymap",
            label: "Key map",
            description: "See which keys are taken and what they do in each part of the app.",
        },
        {
            id: "preview",
            label: "Try shortcuts",
            description: "Press keys and see which action they trigger.",
        },
    ];
    const tabRefs = useRef([]);
    const activate = (index) => {
        const normalizedIndex = (index + tabs.length) % tabs.length;
        const tab = tabs[normalizedIndex];
        if (!tab) {
            return;
        }
        onChange(tab.id);
        queueMicrotask(() => tabRefs.current[normalizedIndex]?.focus());
    };
    return (_jsx("div", { className: "ib-workbench-tabs", role: "tablist", "aria-label": "Input settings tasks", children: tabs.map((tab, index) => (_jsxs("button", { ref: (element) => {
                tabRefs.current[index] = element;
            }, id: `ib-workbench-tab-${tab.id}`, type: "button", role: "tab", "aria-selected": mode === tab.id, "aria-controls": `ib-workbench-panel-${tab.id}`, tabIndex: mode === tab.id ? 0 : -1, className: mode === tab.id ? "is-active" : undefined, title: tab.description, onClick: () => onChange(tab.id), onKeyDown: (event) => {
                switch (event.key) {
                    case "ArrowRight":
                        event.preventDefault();
                        activate(index + 1);
                        break;
                    case "ArrowLeft":
                        event.preventDefault();
                        activate(index - 1);
                        break;
                    case "Home":
                        event.preventDefault();
                        activate(0);
                        break;
                    case "End":
                        event.preventDefault();
                        activate(tabs.length - 1);
                        break;
                }
            }, children: [tab.label, tab.id === "conflicts" && conflictCount > 0 && (_jsx("span", { className: "ib-tab-count", "aria-hidden": "true", children: conflictCount }))] }, tab.id))) }));
}
function PresentationToolbar({ presentation, touchControlsAvailable, onChange, }) {
    return (_jsx("section", { className: "ib-presentation-toolbar", "aria-label": "Shortcut presentation", children: _jsxs("fieldset", { className: "ib-mode-switch", children: [_jsx("legend", { children: "Show as" }), _jsx("button", { type: "button", "aria-pressed": presentation === "list", className: presentation === "list" ? "is-active" : undefined, onClick: () => onChange("list"), children: "List" }), _jsx("button", { type: "button", "aria-pressed": presentation === "keyboard", className: presentation === "keyboard" ? "is-active" : undefined, onClick: () => onChange("keyboard"), children: "Keyboard" }), touchControlsAvailable && (_jsx("button", { type: "button", "aria-pressed": presentation === "mobile", className: presentation === "mobile" ? "is-active" : undefined, onClick: () => onChange("mobile"), children: "Mobile controls" }))] }) }));
}
function useCompactControlsLayout() {
    // Width controls layout only. Input-device presentation is resolved separately.
    const [compact, setCompact] = useState(false);
    useEffect(() => {
        const media = window.matchMedia(COMPACT_PRESENTATION_QUERY);
        const update = () => setCompact(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);
    return compact;
}
function useTouchControlsAvailability() {
    // Touch support is a capability, not a device class. Width still controls only
    // layout, and keyboard configuration remains available on touch/hybrid devices.
    const [available, setAvailable] = useState(false);
    useEffect(() => {
        setAvailable(navigator.maxTouchPoints > 0);
    }, []);
    return available;
}
function ScenarioToolbar({ scenarios, scenario, onScenarioChange, keyboardMode, onKeyboardModeChange, }) {
    return (_jsxs("section", { className: "ib-scenario-toolbar", "aria-label": "Preview context", children: [_jsxs("label", { children: [_jsx("span", { children: "Part of the app" }), _jsx("select", { value: scenario.id, onChange: (event) => onScenarioChange(event.target.value), children: scenarios.map((candidate) => (_jsx("option", { value: candidate.id, children: candidate.label }, candidate.id))) })] }), _jsxs("div", { className: "ib-scenario-description", children: [_jsx("strong", { children: scenario.label }), _jsx("span", { children: scenario.description ?? "Try the shortcuts that work here." })] }), _jsxs("fieldset", { className: "ib-mode-switch", children: [_jsx("legend", { children: "Match keys by" }), _jsx("button", { type: "button", "aria-pressed": keyboardMode === "logical", className: keyboardMode === "logical" ? "is-active" : undefined, onClick: () => onKeyboardModeChange("logical"), children: "Letter" }), _jsx("button", { type: "button", "aria-pressed": keyboardMode === "physical", className: keyboardMode === "physical" ? "is-active" : undefined, onClick: () => onKeyboardModeChange("physical"), children: "Position" })] })] }));
}
function PreviewMode({ bindings, activeBindings, actions, bindingById, conflicts, activeContexts, scenario, keyboardMode, }) {
    const captureRef = useRef(null);
    const historyIdRef = useRef(0);
    const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
    const [capturing, setCapturing] = useState(false);
    const [focused, setFocused] = useState(false);
    const [pressedCodes, setPressedCodes] = useState(() => new Set());
    const [sequence, setSequence] = useState([]);
    const [trace, setTrace] = useState(() => explainResolutionWithContextStack(bindings, [], activeContexts, scenario.stack ?? []));
    const [history, setHistory] = useState([]);
    useEffect(() => {
        setPressedCodes(new Set());
        setSequence([]);
        setTrace(explainResolutionWithContextStack(bindings, [], activeContexts, scenario.stack ?? []));
        setHistory([]);
        historyIdRef.current = 0;
        setCapturing(false);
    }, [keyboardMode, scenario, bindings, activeContexts]);
    const startCapture = () => {
        setCapturing(true);
        queueMicrotask(() => captureRef.current?.focus());
    };
    const stopCapture = () => {
        setCapturing(false);
        setPressedCodes(new Set());
    };
    const onKeyDown = (event) => {
        // Keys only count on the panel itself, so its buttons stay usable, and Tab always moves on.
        const leaving = event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey;
        if (!capturing || event.target !== event.currentTarget || leaving) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.code) {
            setPressedCodes((current) => new Set([...current, event.code]));
        }
        if (event.repeat || event.nativeEvent.isComposing) {
            return;
        }
        const stroke = keyboardEventToStroke(event.nativeEvent, {
            mode: keyboardMode,
            respectDefaultPrevented: false,
            ignoreComposing: true,
        });
        if (!stroke) {
            return;
        }
        let nextSequence = trace.resolution.kind === "pending" ? [...sequence, stroke] : [stroke];
        let nextTrace = explainResolutionWithContextStack(bindings, nextSequence, activeContexts, scenario.stack ?? []);
        if (trace.resolution.kind === "pending" && nextTrace.resolution.kind === "none") {
            nextSequence = [stroke];
            nextTrace = explainResolutionWithContextStack(bindings, nextSequence, activeContexts, scenario.stack ?? []);
        }
        setSequence(nextSequence);
        setTrace(nextTrace);
        historyIdRef.current += 1;
        const historyEntry = {
            id: historyIdRef.current,
            normalized: displaySequence([stroke], layoutLabels),
            physicalCode: event.code || "Unidentified",
            result: resolutionHistoryLabel(nextTrace, actions, bindingById),
        };
        setHistory((current) => [historyEntry, ...current].slice(0, 8));
    };
    const onKeyUp = (event) => {
        if (!event.code) {
            return;
        }
        setPressedCodes((current) => {
            const next = new Set(current);
            next.delete(event.code);
            return next;
        });
    };
    const clearTrace = () => {
        setSequence([]);
        setTrace(explainResolutionWithContextStack(bindings, [], activeContexts, scenario.stack ?? []));
        setHistory([]);
        historyIdRef.current = 0;
        captureRef.current?.focus();
    };
    return (_jsx("div", { className: "ib-preview-layout", children: _jsxs("section", { ref: captureRef, className: ["ib-preview-surface", capturing ? "is-capturing" : ""]
                .filter(Boolean)
                .join(" "), tabIndex: capturing ? 0 : -1, onKeyDown: onKeyDown, onKeyUp: onKeyUp, onFocus: (event) => setFocused(event.target === event.currentTarget), onBlur: () => {
                setFocused(false);
                setPressedCodes(new Set());
            }, "aria-label": "Interactive keyboard shortcut preview", children: [_jsxs("div", { className: "ib-section-heading", children: [_jsx("h2", { children: "Press a shortcut and see what it does" }), _jsxs("div", { className: "ib-preview-actions", children: [!capturing ? (_jsx("button", { type: "button", className: "ib-primary-button", onClick: startCapture, children: "Start preview" })) : (_jsx("button", { type: "button", onClick: stopCapture, children: "Stop preview" })), _jsx("button", { type: "button", onClick: clearTrace, children: "Clear" })] })] }), _jsx("p", { className: "ib-preview-instruction", children: previewInstruction(capturing, focused) }), _jsx(ResolutionPanel, { resolution: trace.resolution, sequence: sequence, actions: actions, bindingById: bindingById, layoutLabels: layoutLabels }), _jsx(KeyboardView, { bindings: activeBindings, conflicts: conflicts, pressedCodes: pressedCodes, highlightedSequence: sequence.filter((stroke) => "key" in stroke), layoutLabels: layoutLabels }), _jsx("p", { className: "ib-reference-help", children: "Colored keys do something here. Shortcuts your browser keeps for itself, such as closing a tab, never reach this page." }), _jsxs("details", { className: "ib-preview-evidence", children: [_jsx("summary", { children: "Why it did that, and recent keys" }), _jsx(ResolutionInspector, { trace: trace, history: history, actions: actions, bindingById: bindingById })] })] }) }));
}
function previewInstruction(capturing, focused) {
    if (!capturing) {
        return "Needs a keyboard. Choose Start preview, then press any shortcut.";
    }
    return focused
        ? "Listening. Press a shortcut, or Tab to get back to the buttons."
        : "Paused. Click this panel to go on.";
}
function ResolutionPanel({ resolution, sequence, actions, bindingById, layoutLabels, }) {
    const pressed = displaySequence(sequence, layoutLabels);
    let title = "Nothing pressed yet";
    let detail = "The action your shortcut triggers will show here.";
    let tone = "idle";
    if (sequence.length > 0) {
        switch (resolution.kind) {
            case "none":
                title = "No action";
                detail = `${pressed} does nothing in this part of the app.`;
                tone = "none";
                break;
            case "resolved": {
                const action = actions.get(resolution.action);
                title = action?.title ?? resolution.action;
                detail = `${pressed} triggers this action here.`;
                tone = "resolved";
                break;
            }
            case "ambiguous": {
                const actionTitles = [
                    ...new Set(resolution.bindingIds.map((bindingId) => {
                        const binding = bindingById.get(bindingId);
                        return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
                    })),
                ];
                title = "Conflict: nothing happens";
                detail = `${pressed} is used by ${actionTitles.join(" and ")}. Settle it under Conflicts.`;
                tone = "ambiguous";
                break;
            }
            case "pending": {
                const continuationActions = [
                    ...new Set(resolution.continuationBindingIds.map((bindingId) => {
                        const binding = bindingById.get(bindingId);
                        return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
                    })),
                ];
                title = "Waiting for the next key";
                detail = `${pressed} starts a longer shortcut${continuationActions.length ? ` for ${continuationActions.join(", ")}` : ""}.`;
                tone = "pending";
                break;
            }
        }
    }
    return (_jsxs("div", { className: `ib-resolution is-${tone}`, "aria-live": "polite", children: [_jsx("span", { className: "ib-resolution-label", children: "Result" }), _jsx("strong", { children: title }), _jsx("p", { children: detail })] }));
}
function resolutionHistoryLabel(trace, actions, bindingById) {
    switch (trace.resolution.kind) {
        case "none":
            return "No action";
        case "resolved":
            return actions.get(trace.resolution.action)?.title ?? trace.resolution.action;
        case "pending":
            return "Waiting for the next key";
        case "ambiguous": {
            const actionNames = [
                ...new Set(trace.resolution.bindingIds.map((bindingId) => {
                    const binding = bindingById.get(bindingId);
                    return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
                })),
            ];
            return `Conflict: ${actionNames.join(", ")}`;
        }
    }
}
function cloneScenario(scenario) {
    return {
        ...scenario,
        activeContexts: [...(scenario.activeContexts ?? [])],
        stack: (scenario.stack ?? []).map((layer) => ({ ...layer })),
    };
}
function modeForView(view) {
    if (view === "conflicts" || view === "keymap" || view === "preview") {
        return view;
    }
    return "shortcuts";
}
