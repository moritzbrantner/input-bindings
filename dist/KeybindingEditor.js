import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { compileActionRegistry, isKeyStroke, validateCompiledRegistry, } from "@moritzbrantner/input-bindings";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { BindingRecorder } from "./BindingRecorder.js";
import { conflictLabel } from "./conflict-label.js";
import { contextLabel, displaySequence, whenLabel } from "./display.js";
import { keyboardLabelForCode } from "./keyboard.js";
import { KeyboardLegend, KeyboardView } from "./KeyboardView.js";
import { contextsForWhen, createActionEditorIndex, nextBindingId, profileFromBindings, sequenceStartsWith, } from "./model.js";
import { ProfileTransfer } from "./ProfileTransfer.js";
import { useKeyboardLayoutLabels } from "./useKeyboardLayoutLabels.js";
import { WorkbenchContext } from "./workbench-context.js";
import { triageConflicts } from "./workbench-model.js";
export function KeybindingEditor({ registry, profile, onProfileChange, compiledRegistry, presentation = "split", className, }) {
    const compiled = useMemo(() => compiledRegistry ?? compileActionRegistry(registry), [compiledRegistry, registry]);
    const report = useMemo(() => validateCompiledRegistry(compiled, profile), [compiled, profile]);
    const effectiveBindings = report.effectiveBindings;
    const workbench = useContext(WorkbenchContext);
    // Inside the workbench the Conflicts task explains the overlaps that already work, so the editor
    // only marks the ones that need a decision.
    const conflicts = useMemo(() => workbench
        ? triageConflicts(effectiveBindings, report.conflicts, workbench.declaredScenarios)
            .attention
        : report.conflicts, [effectiveBindings, report.conflicts, workbench]);
    const layoutLabels = useKeyboardLayoutLabels();
    const openerRef = useRef(null);
    const noticeRef = useRef(null);
    const [notice, setNotice] = useState(null);
    const [confirmingReset, setConfirmingReset] = useState(false);
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState("all");
    const [context, setContext] = useState("all");
    const [device, setDevice] = useState("all");
    const [changedFilter, setChangedFilter] = useState("all");
    const [conflictFilter, setConflictFilter] = useState("all");
    const [shortcutFilter, setShortcutFilter] = useState([]);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const [shortcutRecorderOpen, setShortcutRecorderOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [transferOpen, setTransferOpen] = useState(false);
    const [selectedActionId, setSelectedActionId] = useState();
    const [selectedBindingId, setSelectedBindingId] = useState();
    const [keyboardScope, setKeyboardScope] = useState("visible");
    const [keyboardFilter, setKeyboardFilter] = useState(null);
    const actionById = useMemo(() => new Map(registry.actions.map((action) => [action.id, action])), [registry]);
    const bindingById = useMemo(() => new Map(effectiveBindings.map((binding) => [binding.id, binding])), [effectiveBindings]);
    const conflictsByBinding = useMemo(() => {
        const result = new Map();
        for (const conflict of conflicts) {
            for (const id of [conflict.leftBindingId, conflict.rightBindingId]) {
                const entries = result.get(id) ?? [];
                entries.push(conflict);
                result.set(id, entries);
            }
        }
        return result;
    }, [conflicts]);
    const actionIndex = useMemo(() => createActionEditorIndex(registry, effectiveBindings, conflicts), [conflicts, effectiveBindings, registry]);
    const sortedActions = useMemo(() => [...registry.actions].sort((left, right) => categoryLabel(left).localeCompare(categoryLabel(right)) ||
        left.title.localeCompare(right.title)), [registry]);
    const keyboardFilterIds = useMemo(() => new Set(keyboardFilter?.bindingIds ?? []), [keyboardFilter]);
    const categories = useMemo(() => [...new Set(registry.actions.map((action) => categoryLabel(action)).filter(Boolean))].sort(), [registry]);
    const contexts = useMemo(() => [...new Set(effectiveBindings.flatMap((binding) => contextsForWhen(binding.when)))].sort(), [effectiveBindings]);
    const devices = useMemo(() => [
        ...new Set(registry.actions.flatMap((action) => action.allowedDevices ?? [])),
    ].sort(), [registry]);
    const conflictKinds = useMemo(() => [...new Set(conflicts.map((conflict) => conflict.kind))].sort(), [conflicts]);
    const activeFilterCount = [
        category !== "all",
        context !== "all",
        device !== "all",
        changedFilter !== "all",
        conflictFilter !== "all",
    ].filter(Boolean).length;
    const filteredActions = useMemo(() => {
        const normalizedQuery = query.trim().toLocaleLowerCase();
        return sortedActions.filter((action) => {
            const metadata = actionIndex.get(action.id);
            if (!metadata) {
                return false;
            }
            const bindings = metadata.bindings;
            if (normalizedQuery && !metadata.searchText.includes(normalizedQuery)) {
                return false;
            }
            if (category !== "all" && categoryLabel(action) !== category) {
                return false;
            }
            if (context !== "all" && !metadata.contexts.has(context)) {
                return false;
            }
            if (device !== "all" && !(action.allowedDevices ?? []).includes(device)) {
                return false;
            }
            if (changedFilter === "changed" && !metadata.changed) {
                return false;
            }
            if (changedFilter === "default" && metadata.changed) {
                return false;
            }
            if (conflictFilter === "none" && metadata.conflictKinds.size > 0) {
                return false;
            }
            if (conflictFilter !== "all" &&
                conflictFilter !== "none" &&
                !metadata.conflictKinds.has(conflictFilter)) {
                return false;
            }
            if (shortcutFilter.length > 0 &&
                !bindings.some((binding) => sequenceStartsWith(binding.sequence, shortcutFilter))) {
                return false;
            }
            if (keyboardFilter && !bindings.some((binding) => keyboardFilterIds.has(binding.id))) {
                return false;
            }
            return true;
        });
    }, [
        actionIndex,
        sortedActions,
        query,
        category,
        context,
        device,
        changedFilter,
        conflictFilter,
        shortcutFilter,
        keyboardFilter,
        keyboardFilterIds,
    ]);
    const visibleActionIds = useMemo(() => filteredActions.map((action) => action.id), [filteredActions]);
    useEffect(() => {
        if (selectedActionId && !actionById.has(selectedActionId)) {
            setSelectedActionId(undefined);
            setSelectedBindingId(undefined);
        }
    }, [actionById, selectedActionId]);
    const applyProfile = (next, message) => {
        setNotice({ message, before: profile, after: next });
        // An open recorder may be editing a binding this change removed.
        setEditing(null);
        setConfirmingReset(false);
        onProfileChange(next);
    };
    const applyBindings = (bindings, message) => {
        applyProfile(profileFromBindings(registry, bindings, profile.id), message);
    };
    // For changes that remove the button that was just pressed, which would drop keyboard focus.
    const focusNotice = () => {
        openerRef.current = null;
        queueMicrotask(() => noticeRef.current?.focus({ preventScroll: true }));
    };
    // Undo is only offered while the profile is still the one this change produced.
    const canUndo = notice !== null && sameProfile(notice.after, profile);
    const titleOf = (actionId) => actionById.get(actionId)?.title ?? actionId;
    const openRecorder = (actionId, bindingId) => {
        openerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setShortcutRecorderOpen(false);
        setSelectedActionId(actionId);
        setEditing(bindingId ? { actionId, bindingId } : { actionId });
    };
    // Put the keyboard user, and the scroll position, back where the recorder was opened.
    const returnToOpener = () => {
        const opener = openerRef.current;
        queueMicrotask(() => {
            if (opener?.isConnected && opener !== document.body) {
                opener.focus({ preventScroll: true });
                opener.scrollIntoView({ block: "center" });
            }
        });
    };
    const closeRecorder = () => {
        setEditing(null);
        setShortcutRecorderOpen(false);
        returnToOpener();
    };
    const saveBinding = (actionId, bindingId, sequence, replacedBindingIds) => {
        const replaced = new Set(replacedBindingIds);
        const kept = effectiveBindings.filter((binding) => !replaced.has(binding.id));
        const takenFrom = [
            ...new Set(effectiveBindings
                .filter((binding) => replaced.has(binding.id))
                .map((binding) => titleOf(binding.action))),
        ];
        const message = `${titleOf(actionId)} now uses ${displaySequence(sequence, layoutLabels)}.` +
            (takenFrom.length ? ` Removed it from ${takenFrom.join(", ")}.` : "");
        if (bindingId) {
            if (!bindingById.has(bindingId)) {
                return;
            }
            applyBindings(kept.map((binding) => binding.id === bindingId ? { ...binding, sequence: structuredClone(sequence) } : binding), message);
            setSelectedBindingId(bindingId);
        }
        else {
            const binding = {
                id: nextBindingId(actionId, effectiveBindings),
                action: actionId,
                sequence: structuredClone(sequence),
                when: whenForNewBinding(actionById.get(actionId)),
                priority: 0,
            };
            applyBindings([...kept, binding], message);
            setSelectedBindingId(binding.id);
        }
        setSelectedActionId(actionId);
        closeRecorder();
    };
    const removeBinding = (binding) => {
        applyBindings(effectiveBindings.filter((candidate) => candidate.id !== binding.id), `Removed ${displaySequence(binding.sequence, layoutLabels)} from ${titleOf(binding.action)}.`);
        if (selectedBindingId === binding.id) {
            setSelectedBindingId(undefined);
        }
        focusNotice();
    };
    const resetAction = (action) => {
        const otherBindings = effectiveBindings.filter((binding) => binding.action !== action.id);
        const defaults = (action.defaults ?? []).map((binding) => structuredClone(binding));
        applyBindings([...otherBindings, ...defaults], `${action.title} is back to its default shortcut.`);
        setSelectedActionId(action.id);
        setSelectedBindingId(defaults[0]?.id);
        focusNotice();
    };
    const clearFilters = () => {
        setQuery("");
        setCategory("all");
        setContext("all");
        setDevice("all");
        setChangedFilter("all");
        setConflictFilter("all");
        setShortcutFilter([]);
        setKeyboardFilter(null);
    };
    const groups = groupByTopCategory(filteredActions);
    const editingBinding = editing?.bindingId ? bindingById.get(editing.bindingId) : undefined;
    const editingSequence = editingBinding?.sequence.filter(isKeyStroke) ?? [];
    const selectedAction = selectedActionId ? actionById.get(selectedActionId) : undefined;
    const selectedBinding = selectedBindingId ? bindingById.get(selectedBindingId) : undefined;
    const selectedActionChanged = selectedAction
        ? (actionIndex.get(selectedAction.id)?.changed ?? false)
        : false;
    const selectedActionSupportsKeyboard = selectedAction
        ? (selectedAction.allowedDevices ?? []).includes("keyboard")
        : false;
    return (_jsxs("div", { className: [
            "ib-editor",
            presentation !== "split" ? `ib-editor-${presentation}` : "",
            className,
        ]
            .filter(Boolean)
            .join(" "), children: [_jsxs("div", { className: "ib-toolbar", "aria-label": "Keybinding filters", children: [_jsxs("label", { className: "ib-search", children: [_jsx("span", { children: "Search actions or shortcuts" }), _jsx("input", { type: "search", value: query, onChange: (event) => setQuery(event.target.value), placeholder: "Save, Ctrl+S, timeline\u2026" })] }), _jsxs("div", { className: "ib-shortcut-filter", children: [_jsx("button", { type: "button", onClick: (event) => {
                                    openerRef.current = event.currentTarget;
                                    setEditing(null);
                                    setShortcutRecorderOpen(true);
                                }, children: shortcutFilter.length
                                    ? `Showing ${displaySequence(shortcutFilter, layoutLabels)}`
                                    : "Find by pressing keys" }), shortcutFilter.length > 0 && (_jsx("button", { type: "button", onClick: () => setShortcutFilter([]), "aria-label": "Clear shortcut filter", children: "Clear" }))] }), _jsxs("button", { type: "button", className: "ib-filters-toggle", "aria-expanded": mobileFiltersOpen, "aria-controls": "ib-advanced-filters", onClick: () => setMobileFiltersOpen((open) => !open), children: ["Filters", activeFilterCount > 0 ? ` (${activeFilterCount})` : ""] }), _jsxs("div", { id: "ib-advanced-filters", className: ["ib-filter-grid", mobileFiltersOpen ? "is-open" : ""]
                            .filter(Boolean)
                            .join(" "), children: [_jsx(FilterSelect, { label: "Category", value: category, onChange: setCategory, options: categories }), _jsx(FilterSelect, { label: "Works in", value: context, onChange: setContext, options: contexts, optionLabel: contextLabel }), _jsx(FilterSelect, { label: "Device", value: device, onChange: (value) => setDevice(value), options: devices }), _jsx(FilterSelect, { label: "Changed", value: changedFilter, onChange: (value) => setChangedFilter(value), options: ["changed", "default"], optionLabel: (option) => (option === "changed" ? "Changed by you" : "Still default") }), _jsx(FilterSelect, { label: "Conflict", value: conflictFilter, onChange: (value) => setConflictFilter(value), options: ["none", ...conflictKinds], optionLabel: (option) => option === "none" ? "No conflict" : conflictLabel(option) })] }), _jsxs("div", { className: "ib-toolbar-actions", children: [keyboardFilter && (_jsxs("button", { type: "button", onClick: () => setKeyboardFilter(null), children: ["Clear keyboard filter: ", keyboardLabelForCode(keyboardFilter.code, layoutLabels)] })), _jsx("button", { type: "button", disabled: profile.patches.length === 0, "aria-expanded": confirmingReset, onClick: (event) => {
                                    openerRef.current = event.currentTarget;
                                    setConfirmingReset(true);
                                }, children: "Reset all" }), _jsx("button", { type: "button", onClick: () => setTransferOpen((open) => !open), children: "Import / export" })] })] }), confirmingReset && profile.patches.length > 0 && (_jsxs("div", { className: "ib-confirm", role: "group", "aria-label": "Confirm reset", children: [_jsx("p", { children: "Put every shortcut back to its default? Your changes will be lost." }), _jsx("button", { type: "button", onClick: () => {
                            applyProfile({ id: profile.id, patches: [] }, "All shortcuts are back to default.");
                            focusNotice();
                        }, children: "Yes, reset every shortcut" }), _jsx("button", { type: "button", autoFocus: true, className: "ib-primary-button", onClick: () => {
                            setConfirmingReset(false);
                            returnToOpener();
                        }, children: "Keep my changes" })] })), _jsx("div", { ref: noticeRef, tabIndex: -1, role: "status", className: notice ? "ib-notice" : "ib-visually-hidden", children: notice && (_jsxs(_Fragment, { children: [_jsx("span", { children: notice.message }), canUndo && (_jsx("button", { type: "button", onClick: () => {
                                applyProfile(notice.before, "Change undone.");
                                focusNotice();
                            }, children: "Undo" })), _jsx("button", { type: "button", onClick: () => {
                                setNotice(null);
                                returnToOpener();
                            }, children: "Close" })] })) }), !report.valid && (_jsxs("section", { className: "ib-diagnostics", "aria-labelledby": "ib-validation-heading", children: [_jsx("h2", { id: "ib-validation-heading", children: "Configuration needs attention" }), _jsx("ul", { children: report.diagnostics.map((diagnostic, index) => (_jsxs("li", { children: [diagnostic.kind, diagnostic.actionId ? ` · action ${diagnostic.actionId}` : "", diagnostic.bindingId ? ` · binding ${diagnostic.bindingId}` : ""] }, `${diagnostic.kind}-${diagnostic.bindingId ?? ""}-${index}`))) })] })), transferOpen && (_jsx(ProfileTransfer, { compiledRegistry: compiled, profile: profile, onApply: (next) => {
                    applyProfile(next, "Imported shortcuts are in use.");
                    setTransferOpen(false);
                }, onClose: () => setTransferOpen(false) })), shortcutRecorderOpen && (_jsx(BindingRecorder, { title: "Find an action by its shortcut", initialSequence: shortcutFilter, allBindings: effectiveBindings, allConflicts: conflicts, actions: actionById, layoutLabels: layoutLabels, onCancel: closeRecorder, onSave: (sequence) => {
                    setShortcutFilter(sequence);
                    closeRecorder();
                } })), editing && (_jsx(BindingRecorder, { title: `${editing.bindingId ? "Edit" : "Add"} binding for ${titleOf(editing.actionId)}`, initialSequence: editingSequence, allBindings: effectiveBindings, allConflicts: conflicts, actions: actionById, actionId: editing.actionId, existingBinding: editingBinding, when: whenForNewBinding(actionById.get(editing.actionId)), layoutLabels: layoutLabels, onCancel: closeRecorder, onSave: (sequence, replacedBindingIds) => saveBinding(editing.actionId, editing.bindingId, sequence, replacedBindingIds) }, `${editing.actionId}:${editing.bindingId ?? ""}`)), _jsxs("div", { className: "ib-workspace", children: [presentation !== "keyboard" && (_jsxs("div", { className: "ib-table", role: "table", "aria-label": "Keybindings", children: [_jsxs("div", { className: "ib-table-head", role: "row", children: [_jsx("span", { role: "columnheader", children: "Action" }), _jsx("span", { role: "columnheader", children: "Shortcuts" }), _jsx("span", { role: "columnheader", children: "Details" })] }), groups.map(([group, actions]) => (_jsxs("div", { role: "rowgroup", "aria-label": group, children: [_jsx("div", { className: "ib-group-heading", role: "row", children: _jsx("span", { role: "rowheader", children: group }) }), actions.map((action) => {
                                        const metadata = actionIndex.get(action.id);
                                        const bindings = metadata?.bindings ?? [];
                                        const changed = metadata?.changed ?? false;
                                        const canAddKeyboard = (action.allowedDevices ?? []).includes("keyboard");
                                        const actionSelected = selectedActionId === action.id;
                                        const subcategory = (action.categoryPath ?? []).slice(1).join(" / ");
                                        return (_jsxs("div", { className: ["ib-row", actionSelected ? "is-selected" : ""]
                                                .filter(Boolean)
                                                .join(" "), role: "row", onClick: () => {
                                                setSelectedActionId(action.id);
                                                if (presentation === "split" && keyboardScope === "visible") {
                                                    setKeyboardScope("selectedAction");
                                                }
                                            }, children: [_jsxs("div", { className: "ib-action", role: "cell", children: [_jsxs("div", { className: "ib-action-title-line", children: [_jsx("strong", { children: action.title }), changed && _jsx("span", { className: "ib-state-label", children: "Changed" })] }), action.description && _jsx("p", { children: action.description }), subcategory && _jsx("span", { className: "ib-muted", children: subcategory })] }), _jsxs("div", { className: "ib-binding-list", role: "cell", children: [bindings.length === 0 && _jsx("span", { className: "ib-muted", children: "No shortcut" }), bindings.map((binding) => (_jsx(BindingEntry, { binding: binding, actionTitle: action.title, layoutLabels: layoutLabels, selected: selectedBindingId === binding.id, conflicts: conflictsByBinding.get(binding.id) ?? [], bindingById: bindingById, actionById: actionById, onSelect: () => {
                                                                setSelectedActionId(action.id);
                                                                setSelectedBindingId(binding.id);
                                                                if (presentation === "split") {
                                                                    setKeyboardScope("selectedAction");
                                                                }
                                                            }, onEdit: binding.sequence.every(isKeyStroke)
                                                                ? () => openRecorder(action.id, binding.id)
                                                                : undefined, onRemove: () => removeBinding(binding) }, binding.id))), _jsx("button", { type: "button", disabled: !canAddKeyboard, "aria-label": `Add binding for ${action.title}`, onClick: (event) => {
                                                                event.stopPropagation();
                                                                openRecorder(action.id);
                                                            }, children: "Add binding" })] }), _jsxs("div", { className: "ib-details", role: "cell", children: [changed && (_jsx("button", { type: "button", "aria-label": `Reset action ${action.title}`, onClick: (event) => {
                                                                event.stopPropagation();
                                                                resetAction(action);
                                                            }, children: "Reset action" })), _jsxs("details", { onClick: (event) => event.stopPropagation(), children: [_jsx("summary", { "aria-label": `More about ${action.title}`, children: "More" }), _jsxs("span", { children: ["Id: ", action.id] }), _jsxs("span", { children: ["Holding the key:", " ", action.repeatPolicy === "allow" ? "repeats it" : "runs it once"] }), _jsxs("span", { children: ["Devices: ", (action.allowedDevices ?? []).join(", ") || "none"] }), action.provenance && (_jsxs("span", { children: ["Comes from: ", action.provenance.source, action.provenance.version ? ` ${action.provenance.version}` : ""] }))] })] })] }, action.id));
                                    })] }, group)))] })), filteredActions.length === 0 && (_jsxs("div", { className: "ib-empty", children: [_jsx("p", { children: "No action matches your search and filters." }), _jsx("button", { type: "button", onClick: clearFilters, children: "Show all actions" })] })), presentation !== "list" && (_jsxs("aside", { className: "ib-keyboard-panel", "aria-labelledby": "ib-keyboard-heading", children: [_jsxs("div", { className: "ib-keyboard-panel-heading", children: [_jsxs("div", { children: [_jsx("h2", { id: "ib-keyboard-heading", children: "Keyboard overview" }), _jsx("p", { children: "Colored keys are taken. Click one to see what it does and change it. The letters follow your keyboard layout where the browser reports it." })] }), _jsxs("label", { children: ["Show", _jsxs("select", { value: keyboardScope, onChange: (event) => setKeyboardScope(event.target.value), children: [_jsx("option", { value: "visible", children: "All listed actions" }), _jsx("option", { value: "selectedAction", children: "Selected action" }), _jsx("option", { value: "context", children: "Actions in the \u201CWorks in\u201D filter" }), _jsx("option", { value: "conflicts", children: "Conflicts only" })] })] })] }), _jsxs("div", { className: "ib-keyboard-selection", "aria-live": "polite", children: [_jsx("strong", { children: selectedAction?.title ?? "No action selected" }), !selectedAction && _jsx("span", { children: "Click a colored key below." }), selectedBinding && (_jsxs("span", { children: [displaySequence(selectedBinding.sequence, layoutLabels), " \u00B7", " ", whenLabel(selectedBinding.when)] })), keyboardFilter && keyboardFilter.bindingIds.length > 1 && (_jsxs("div", { className: "ib-keyboard-choices", children: [_jsxs("span", { children: [keyboardLabelForCode(keyboardFilter.code, layoutLabels), " is also part of:"] }), keyboardFilter.bindingIds.map((id) => {
                                                const binding = bindingById.get(id);
                                                return binding && id !== selectedBindingId ? (_jsxs("button", { type: "button", onClick: () => {
                                                        setSelectedActionId(binding.action);
                                                        setSelectedBindingId(id);
                                                    }, children: [titleOf(binding.action), " ", _jsx("kbd", { children: displaySequence(binding.sequence, layoutLabels) })] }, id)) : null;
                                            })] })), selectedAction && (_jsxs("div", { className: "ib-keyboard-selection-actions", "aria-label": "Selected shortcut actions", children: [selectedBinding?.sequence.every(isKeyStroke) && (_jsx("button", { type: "button", onClick: () => openRecorder(selectedAction.id, selectedBinding.id), children: "Edit binding" })), selectedBinding && (_jsx("button", { type: "button", onClick: () => removeBinding(selectedBinding), children: "Remove binding" })), _jsx("button", { type: "button", disabled: !selectedActionSupportsKeyboard, onClick: () => openRecorder(selectedAction.id), children: "Add binding" }), selectedActionChanged && (_jsx("button", { type: "button", onClick: () => resetAction(selectedAction), children: "Reset action" }))] }))] }), _jsx(KeyboardView, { bindings: effectiveBindings, conflicts: conflicts, selectedActionId: selectedActionId, selectedBindingId: selectedBindingId, scope: keyboardScope, context: context === "all" ? undefined : context, visibleActionIds: visibleActionIds, layoutLabels: layoutLabels, onKeyInspect: (code, bindingIds) => {
                                    setKeyboardFilter(bindingIds.length ? { code, bindingIds } : null);
                                    const first = bindingIds[0] ? bindingById.get(bindingIds[0]) : undefined;
                                    if (first) {
                                        setSelectedBindingId(first.id);
                                        setSelectedActionId(first.action);
                                    }
                                    else {
                                        setSelectedBindingId(undefined);
                                        setSelectedActionId(undefined);
                                    }
                                } }), _jsx("p", { className: "ib-keyboard-swipe", children: "Swipe the keyboard sideways to see the rest of it." }), _jsx(KeyboardLegend, {})] }))] })] }));
}
function sameProfile(left, right) {
    return left === right || JSON.stringify(left) === JSON.stringify(right);
}
/** An added shortcut works where the action's default one does, not everywhere. */
function whenForNewBinding(action) {
    return structuredClone(action?.defaults?.[0]?.when ?? { op: "always" });
}
function groupByTopCategory(actions) {
    const groups = new Map();
    for (const action of actions) {
        const group = action.categoryPath?.[0] ?? "Other";
        const entries = groups.get(group);
        if (entries) {
            entries.push(action);
        }
        else {
            groups.set(group, [action]);
        }
    }
    return [...groups];
}
function BindingEntry({ binding, actionTitle, layoutLabels, selected, conflicts, bindingById, actionById, onSelect, onEdit, onRemove, }) {
    const shortcut = displaySequence(binding.sequence, layoutLabels);
    return (_jsxs("div", { className: ["ib-binding", selected ? "is-selected" : ""].filter(Boolean).join(" "), onClick: (event) => {
            event.stopPropagation();
            onSelect();
        }, children: [_jsxs("div", { className: "ib-binding-main", children: [_jsx("button", { type: "button", className: "ib-binding-shortcut", "aria-label": `${shortcut}, ${onEdit ? "change" : "select"} shortcut for ${actionTitle}`, title: onEdit ? "Click to change" : undefined, onClick: onEdit, children: _jsx("kbd", { children: shortcut }) }), _jsx("span", { className: "ib-context", children: whenLabel(binding.when) }), _jsx("button", { type: "button", disabled: !onEdit, "aria-label": `Edit ${shortcut} for ${actionTitle}`, title: onEdit ? undefined : "Only keyboard shortcuts can be edited here.", onClick: onEdit, children: "Edit" }), _jsx("button", { type: "button", "aria-label": `Remove ${shortcut} from ${actionTitle}`, onClick: onRemove, children: "Remove" })] }), conflicts.length > 0 && (_jsx("ul", { className: "ib-conflicts", children: conflicts.map((conflict) => {
                    const otherId = conflict.leftBindingId === binding.id
                        ? conflict.rightBindingId
                        : conflict.leftBindingId;
                    const other = bindingById.get(otherId);
                    const otherAction = other ? actionById.get(other.action) : undefined;
                    return (_jsxs("li", { children: [conflictLabel(conflict.kind), " with ", otherAction?.title ?? other?.action ?? otherId, conflict.witnessContexts?.length
                                ? ` (${conflict.witnessContexts.map(contextLabel).join(", ")})`
                                : ""] }, `${conflict.kind}-${otherId}`));
                }) }))] }));
}
function FilterSelect({ label, value, onChange, options, optionLabel = capitalize, }) {
    return (_jsxs("label", { className: "ib-filter-select", children: [_jsx("span", { children: label }), _jsxs("select", { value: value, onChange: (event) => onChange(event.target.value), children: [_jsx("option", { value: "all", children: "All" }), options.map((option) => (_jsx("option", { value: option, children: optionLabel(option) }, option)))] })] }));
}
function categoryLabel(action) {
    return (action.categoryPath ?? []).join(" / ");
}
function capitalize(value) {
    return value.replace(/^./, (character) => character.toUpperCase());
}
