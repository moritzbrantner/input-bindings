import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { analyzeConflicts, analyzePlatformConflicts, } from "@moritzbrantner/input-bindings";
import { isModifierOnlyKeyboardValue, keyboardEventToStroke, normalizeLogicalKey, } from "@moritzbrantner/input-bindings-web";
import { DEFAULT_WEB_PLATFORM_CONFLICT_CATALOG, detectPlatformConflictEnvironment, } from "@moritzbrantner/input-bindings-web/platform-conflicts";
import { useContext, useEffect, useId, useMemo, useRef, useState, } from "react";
import { displaySequence, displayStroke, whenLabel } from "./display.js";
import { keyboardLabelForCode } from "./keyboard.js";
import { KeyboardLegend, KeyboardView } from "./KeyboardView.js";
import { WorkbenchContext } from "./workbench-context.js";
import { triageConflicts } from "./workbench-model.js";
const MAX_STEPS = 4;
const PREVIEW_BINDING_ID = "__input-bindings-preview__";
function normalizeManualKeyValue(value, mode) {
    const trimmed = value.trim();
    if (!trimmed) {
        return undefined;
    }
    let normalized = trimmed;
    if (mode === "logical") {
        normalized = normalizeLogicalKey(trimmed);
    }
    else if (/^[a-z]$/i.test(trimmed)) {
        normalized = `Key${trimmed.toUpperCase()}`;
    }
    else if (/^[0-9]$/.test(trimmed)) {
        normalized = `Digit${trimmed}`;
    }
    return isModifierOnlyKeyboardValue(normalized, mode) ? undefined : normalized;
}
function byLetter(stroke, layoutLabels) {
    if (stroke.key.kind === "logical") {
        return stroke;
    }
    const label = keyboardLabelForCode(stroke.key.value, layoutLabels);
    return {
        ...stroke,
        key: { kind: "logical", value: label.length === 1 ? label.toLocaleLowerCase() : label },
    };
}
export function BindingRecorder({ title, initialSequence, allBindings, allConflicts, actions, actionId, existingBinding, when, layoutLabels, onSave, onCancel, }) {
    const declaredScenarios = useContext(WorkbenchContext)?.declaredScenarios ?? null;
    const [sequence, setSequence] = useState(() => initialSequence.map((stroke) => structuredClone(stroke)));
    const [mode, setMode] = useState(initialSequence[0]?.key.kind ?? "logical");
    const [severalKeys, setSeveralKeys] = useState(initialSequence.length > 1);
    const [focused, setFocused] = useState(false);
    const [pressedCodes, setPressedCodes] = useState(() => new Set());
    const [feedback, setFeedback] = useState("");
    const [manualKey, setManualKey] = useState("");
    const [manualModifiers, setManualModifiers] = useState({});
    const sectionRef = useRef(null);
    const captureRef = useRef(null);
    // The shortcut the recorder opened with is replaced by the first key, never extended by it.
    const startsOver = useRef(true);
    const manualKeyListId = useId();
    const hintId = useId();
    // The button that opened the recorder can be far down the list, so bring the recorder to the
    // user and start listening at once.
    useEffect(() => {
        captureRef.current?.focus({ preventScroll: true });
        sectionRef.current?.scrollIntoView({ block: "start" });
    }, []);
    const previewBinding = useMemo(() => {
        if (!actionId || sequence.length === 0) {
            return undefined;
        }
        return existingBinding
            ? { ...existingBinding, sequence: structuredClone(sequence) }
            : {
                id: PREVIEW_BINDING_ID,
                action: actionId,
                sequence: structuredClone(sequence),
                when: when ?? { op: "always" },
                priority: 0,
            };
    }, [actionId, existingBinding, sequence, when]);
    const overlaps = useMemo(() => {
        if (!previewBinding) {
            return { clashes: [], shared: [] };
        }
        const candidates = [
            ...allBindings.filter((binding) => binding.id !== previewBinding.id),
            previewBinding,
        ];
        const own = analyzeConflicts(candidates).filter((conflict) => conflict.leftBindingId === previewBinding.id ||
            conflict.rightBindingId === previewBinding.id);
        const { attention, settled } = triageConflicts(candidates, own, declaredScenarios);
        const others = (conflicts) => {
            const ids = new Set(conflicts.flatMap(({ leftBindingId, rightBindingId }) => [leftBindingId, rightBindingId]));
            return allBindings.filter((binding) => binding.id !== previewBinding.id && ids.has(binding.id));
        };
        return { clashes: others(attention), shared: others(settled) };
    }, [allBindings, declaredScenarios, previewBinding]);
    const reserved = useMemo(() => previewBinding
        ? analyzePlatformConflicts(
        // The catalog names letters, so a key position is looked up by the letter it types.
        [
            {
                ...previewBinding,
                sequence: sequence.map((stroke) => byLetter(stroke, layoutLabels)),
            },
        ], DEFAULT_WEB_PLATFORM_CONFLICT_CATALOG, detectPlatformConflictEnvironment(navigator)).filter(({ kind }) => kind !== "altGraphSensitive" && kind !== "imeSensitive")
        : [], [layoutLabels, previewBinding, sequence]);
    const actionTitle = (binding) => actions.get(binding.action)?.title ?? binding.action;
    const shown = (value) => displaySequence(value, layoutLabels);
    const clashingTitles = [...new Set(overlaps.clashes.map(actionTitle))].join(", ");
    const normalizedManualKey = normalizeManualKeyValue(manualKey, mode);
    const manualStroke = normalizedManualKey
        ? {
            key: { kind: mode, value: normalizedManualKey },
            modifiers: { ...manualModifiers },
        }
        : undefined;
    const accept = (next) => {
        startsOver.current = false;
        setSequence(next);
        setFeedback(`${shown(next)}. Not saved yet.`);
    };
    const applyManualStroke = (replace) => {
        if (!manualStroke) {
            return;
        }
        accept(replace ? [manualStroke] : [...sequence, manualStroke].slice(0, MAX_STEPS));
        setManualKey("");
    };
    const onCaptureKeyDown = (event) => {
        const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
        // Tab moves on and Escape cancels, so the recorder never holds a keyboard user captive.
        if (plain && (event.key === "Tab" || (event.key === "Escape" && !event.shiftKey))) {
            return;
        }
        if (event.code) {
            setPressedCodes((current) => current.has(event.code) ? current : new Set([...current, event.code]));
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) {
            return;
        }
        if (event.nativeEvent.isComposing) {
            setFeedback("Finish the character you are composing, then press the shortcut.");
            return;
        }
        const stroke = keyboardEventToStroke(event.nativeEvent, {
            mode,
            respectDefaultPrevented: false,
            ignoreComposing: true,
            ignoreModifierOnly: true,
        });
        if (!stroke) {
            return;
        }
        if (!severalKeys || startsOver.current) {
            accept([stroke]);
        }
        else if (sequence.length < MAX_STEPS) {
            accept([...sequence, stroke]);
        }
        else {
            setFeedback(`A shortcut can have at most ${MAX_STEPS} keys in a row.`);
        }
    };
    const onCaptureKeyUp = (event) => {
        event.stopPropagation();
        setPressedCodes((current) => {
            const next = new Set(current);
            next.delete(event.code);
            return next;
        });
    };
    const onSectionKeyDown = (event) => {
        const inField = event.target instanceof Element && event.target.matches("input:not([type=checkbox]), select");
        if (event.key === "Escape" && !inField && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
        }
    };
    const removeSteps = (next) => {
        startsOver.current = next.length === 0;
        setSequence(next);
        setFeedback(next.length ? `${shown(next)}. Not saved yet.` : "Cleared. Press a new shortcut.");
        captureRef.current?.focus();
    };
    return (_jsxs("section", { ref: sectionRef, className: "ib-recorder", "aria-labelledby": "ib-recorder-title", onKeyDown: onSectionKeyDown, children: [_jsxs("div", { className: "ib-recorder-heading", children: [_jsxs("div", { children: [_jsx("h2", { id: "ib-recorder-title", children: title }), previewBinding && (_jsxs("p", { className: "ib-recorder-hint", children: ["Works in: ", whenLabel(previewBinding.when)] }))] }), _jsxs("label", { children: ["Match by", _jsxs("select", { value: mode, onChange: (event) => setMode(event.target.value), children: [_jsx("option", { value: "logical", children: "Letter on the key" }), _jsx("option", { value: "physical", children: "Position on the keyboard" })] })] })] }), _jsxs("div", { className: "ib-recorder-grid", children: [_jsxs("div", { children: [_jsxs("div", { ref: captureRef, className: ["ib-capture", focused ? "is-listening" : ""].filter(Boolean).join(" "), tabIndex: 0, role: "application", "aria-label": "Shortcut recorder", "aria-describedby": hintId, onFocus: () => setFocused(true), onBlur: () => {
                                    setFocused(false);
                                    setPressedCodes(new Set());
                                }, onKeyDown: onCaptureKeyDown, onKeyUp: onCaptureKeyUp, children: [_jsx("span", { className: "ib-capture-status", children: focused ? "Listening: press the new shortcut" : "Paused: click here to record a key" }), _jsx("strong", { children: sequence.length > 0 ? shown(sequence) : "No shortcut yet" })] }), _jsx("p", { className: "ib-recorder-hint", id: hintId, children: "Escape cancels and Tab leaves the recorder. To use either of them as a shortcut, type it below." }), _jsx("p", { className: "ib-visually-hidden", "aria-live": "polite", children: feedback }), _jsxs("label", { className: "ib-recorder-several", children: [_jsx("input", { type: "checkbox", checked: severalKeys, onChange: (event) => {
                                            setSeveralKeys(event.target.checked);
                                            if (!event.target.checked) {
                                                setSequence((current) => current.slice(0, 1));
                                            }
                                        } }), "Several keys one after another (up to ", MAX_STEPS, ")"] }), overlaps.clashes.length > 0 && (_jsxs("div", { className: "ib-recorder-conflicts", role: "status", children: [_jsxs("strong", { children: [shown(sequence), " is already used by:"] }), _jsx("ul", { children: overlaps.clashes.map((binding) => (_jsxs("li", { children: [actionTitle(binding), " (", whenLabel(binding.when), ")"] }, binding.id))) }), _jsx("p", { children: "If you keep both, the app cannot tell which one you mean." })] })), overlaps.shared.length > 0 && (_jsxs("p", { className: "ib-recorder-note", children: ["Overlaps with", " ", overlaps.shared
                                        .map((binding) => `${actionTitle(binding)} (${whenLabel(binding.when)})`)
                                        .join(", "), ". That is fine: the app can tell them apart."] })), reserved.map((entry) => (_jsxs("p", { className: "ib-recorder-note is-warning", children: [entry.title, " with this shortcut, so it may never reach the app."] }, entry.ruleId ?? entry.title))), _jsxs("div", { className: "ib-recorder-actions", children: [overlaps.clashes.length > 0 ? (_jsxs(_Fragment, { children: [_jsxs("button", { type: "button", className: "ib-primary-button", onClick: () => onSave(sequence, overlaps.clashes.map((binding) => binding.id)), children: ["Replace: take it from ", clashingTitles] }), _jsx("button", { type: "button", onClick: () => onSave(sequence, []), children: "Keep both" })] })) : (_jsx("button", { type: "button", className: "ib-primary-button", disabled: sequence.length === 0, onClick: () => onSave(sequence, []), children: "Save" })), _jsx("button", { type: "button", onClick: onCancel, children: "Cancel" }), sequence.length > 1 && (_jsx("button", { type: "button", onClick: () => removeSteps(sequence.slice(0, -1)), children: "Remove last key" })), _jsx("button", { type: "button", disabled: sequence.length === 0, onClick: () => removeSteps([]), children: "Clear" })] }), _jsxs("section", { className: "ib-manual-binding", "aria-label": "Manual shortcut entry", children: [_jsxs("div", { className: "ib-manual-binding-heading", children: [_jsx("strong", { children: "Or type it" }), _jsx("span", { children: "For touch screens, and for Tab and Escape." })] }), _jsxs("div", { className: "ib-manual-binding-grid", children: [_jsxs("label", { className: "ib-manual-key", children: [_jsx("span", { children: mode === "physical" ? "Key position" : "Key" }), _jsx("input", { type: "text", value: manualKey, list: manualKeyListId, autoCapitalize: "none", autoCorrect: "off", spellCheck: false, placeholder: mode === "physical" ? "KeyW, Space, ArrowLeft…" : "s, Escape, Enter…", "aria-label": "Manual key or code", onChange: (event) => setManualKey(event.target.value), onKeyDown: (event) => {
                                                            if (event.key === "Enter" && manualStroke) {
                                                                event.preventDefault();
                                                                applyManualStroke(true);
                                                            }
                                                        } }), _jsxs("datalist", { id: manualKeyListId, children: [_jsx("option", { value: "Escape" }), _jsx("option", { value: "Enter" }), _jsx("option", { value: "Tab" }), _jsx("option", { value: "Space" }), _jsx("option", { value: "Backspace" }), _jsx("option", { value: "Delete" }), _jsx("option", { value: "ArrowUp" }), _jsx("option", { value: "ArrowDown" }), _jsx("option", { value: "ArrowLeft" }), _jsx("option", { value: "ArrowRight" }), _jsx("option", { value: "Home" }), _jsx("option", { value: "End" })] })] }), _jsxs("fieldset", { className: "ib-manual-modifiers", children: [_jsx("legend", { children: "Held at the same time" }), ["ctrl", "alt", "shift", "meta", "altGraph"].map((modifier) => (_jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: Boolean(manualModifiers[modifier]), onChange: (event) => setManualModifiers((current) => ({
                                                                    ...current,
                                                                    [modifier]: event.target.checked || undefined,
                                                                })) }), _jsx("span", { children: {
                                                                    ctrl: "Ctrl",
                                                                    meta: "Meta",
                                                                    altGraph: "AltGraph",
                                                                    alt: "Alt",
                                                                    shift: "Shift",
                                                                }[modifier] })] }, modifier)))] })] }), _jsxs("div", { className: "ib-manual-binding-actions", children: [_jsx("button", { type: "button", disabled: !manualStroke, onClick: () => applyManualStroke(true), children: manualStroke
                                                    ? `Set shortcut to ${displayStroke(manualStroke, layoutLabels)}`
                                                    : "Set shortcut" }), severalKeys && (_jsx("button", { type: "button", disabled: !manualStroke || sequence.length >= MAX_STEPS, onClick: () => applyManualStroke(false), children: "Add as next key" }))] })] })] }), _jsxs("div", { className: "ib-recorder-keyboard", children: [_jsx("h3", { children: "Keys already in use" }), _jsx(KeyboardView, { bindings: allBindings, conflicts: allConflicts, selectedActionId: actionId, selectedBindingId: existingBinding?.id, scope: "visible", pressedCodes: pressedCodes, highlightedSequence: sequence, layoutLabels: layoutLabels }), _jsx(KeyboardLegend, {})] })] })] }));
}
