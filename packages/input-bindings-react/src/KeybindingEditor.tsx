import {
  compileActionRegistry,
  isKeyStroke,
  validateCompiledRegistry,
  type ActionDefinition,
  type ActionRegistry,
  type Binding,
  type CompiledActionRegistry,
  type Conflict,
  type ConflictKind,
  type DeviceClass,
  type KeyStroke,
  type Profile,
  type WhenExpr,
} from "@moritzbrantner/input-bindings";
import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { BindingRecorder } from "./BindingRecorder.tsx";
import { conflictLabel } from "./conflict-label.ts";
import { contextLabel, displaySequence, whenLabel } from "./display.ts";
import { keyboardLabelForCode } from "./keyboard.ts";
import { KeyboardLegend, KeyboardView, type KeyboardScope } from "./KeyboardView.tsx";
import {
  contextsForWhen,
  createActionEditorIndex,
  nextBindingId,
  profileFromBindings,
  sequenceStartsWith,
} from "./model.ts";
import { ProfileTransfer } from "./ProfileTransfer.tsx";
import { useKeyboardLayoutLabels } from "./useKeyboardLayoutLabels.ts";
import { WorkbenchContext } from "./workbench-context.ts";
import { triageConflicts } from "./workbench-model.ts";

export type KeybindingEditorPresentation = "split" | "list" | "keyboard";

export type KeybindingEditorProps = {
  registry: ActionRegistry;
  profile: Profile;
  onProfileChange: (profile: Profile) => void;
  compiledRegistry?: CompiledActionRegistry;
  presentation?: KeybindingEditorPresentation;
  className?: string;
};

type ChangedFilter = "all" | "changed" | "default";
type ConflictFilter = "all" | "none" | ConflictKind;
/** The last change, so it can be announced and taken back. */
type ChangeNotice = { message: string; before: Profile; after: Profile };

export function KeybindingEditor({
  registry,
  profile,
  onProfileChange,
  compiledRegistry,
  presentation = "split",
  className,
}: KeybindingEditorProps) {
  const compiled = useMemo(
    () => compiledRegistry ?? compileActionRegistry(registry),
    [compiledRegistry, registry],
  );
  const report = useMemo(() => validateCompiledRegistry(compiled, profile), [compiled, profile]);
  const effectiveBindings = report.effectiveBindings;
  const workbench = useContext(WorkbenchContext);
  // Inside the workbench the Conflicts task explains the overlaps that already work, so the editor
  // only marks the ones that need a decision.
  const conflicts = useMemo(
    () =>
      workbench
        ? triageConflicts(effectiveBindings, report.conflicts, workbench.declaredScenarios)
            .attention
        : report.conflicts,
    [effectiveBindings, report.conflicts, workbench],
  );
  const layoutLabels = useKeyboardLayoutLabels();
  const openerRef = useRef<HTMLElement | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<ChangeNotice | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [context, setContext] = useState("all");
  const [device, setDevice] = useState<"all" | DeviceClass>("all");
  const [changedFilter, setChangedFilter] = useState<ChangedFilter>("all");
  const [conflictFilter, setConflictFilter] = useState<ConflictFilter>("all");
  const [shortcutFilter, setShortcutFilter] = useState<KeyStroke[]>([]);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [shortcutRecorderOpen, setShortcutRecorderOpen] = useState(false);
  const [editing, setEditing] = useState<{ actionId: string; bindingId?: string } | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [selectedActionId, setSelectedActionId] = useState<string | undefined>();
  const [selectedBindingId, setSelectedBindingId] = useState<string | undefined>();
  const [keyboardScope, setKeyboardScope] = useState<KeyboardScope>("visible");
  const [keyboardFilter, setKeyboardFilter] = useState<{
    code: string;
    bindingIds: string[];
  } | null>(null);

  const actionById = useMemo(
    () => new Map(registry.actions.map((action) => [action.id, action])),
    [registry],
  );
  const bindingById = useMemo(
    () => new Map(effectiveBindings.map((binding) => [binding.id, binding])),
    [effectiveBindings],
  );
  const conflictsByBinding = useMemo(() => {
    const result = new Map<string, Conflict[]>();
    for (const conflict of conflicts) {
      for (const id of [conflict.leftBindingId, conflict.rightBindingId]) {
        const entries = result.get(id) ?? [];
        entries.push(conflict);
        result.set(id, entries);
      }
    }
    return result;
  }, [conflicts]);

  const actionIndex = useMemo(
    () => createActionEditorIndex(registry, effectiveBindings, conflicts),
    [conflicts, effectiveBindings, registry],
  );
  const sortedActions = useMemo(
    () =>
      [...registry.actions].sort(
        (left, right) =>
          categoryLabel(left).localeCompare(categoryLabel(right)) ||
          left.title.localeCompare(right.title),
      ),
    [registry],
  );
  const keyboardFilterIds = useMemo(
    () => new Set(keyboardFilter?.bindingIds ?? []),
    [keyboardFilter],
  );

  const categories = useMemo(
    () =>
      [...new Set(registry.actions.map((action) => categoryLabel(action)).filter(Boolean))].sort(),
    [registry],
  );
  const contexts = useMemo(
    () =>
      [...new Set(effectiveBindings.flatMap((binding) => contextsForWhen(binding.when)))].sort(),
    [effectiveBindings],
  );
  const devices = useMemo(
    () =>
      [
        ...new Set(registry.actions.flatMap((action) => action.allowedDevices ?? [])),
      ].sort() as DeviceClass[],
    [registry],
  );
  const conflictKinds = useMemo(
    () => [...new Set(conflicts.map((conflict) => conflict.kind))].sort(),
    [conflicts],
  );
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
      if (
        conflictFilter !== "all" &&
        conflictFilter !== "none" &&
        !metadata.conflictKinds.has(conflictFilter)
      ) {
        return false;
      }
      if (
        shortcutFilter.length > 0 &&
        !bindings.some((binding) => sequenceStartsWith(binding.sequence, shortcutFilter))
      ) {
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

  const visibleActionIds = useMemo(
    () => filteredActions.map((action) => action.id),
    [filteredActions],
  );

  useEffect(() => {
    if (selectedActionId && !actionById.has(selectedActionId)) {
      setSelectedActionId(undefined);
      setSelectedBindingId(undefined);
    }
  }, [actionById, selectedActionId]);

  const applyProfile = (next: Profile, message: string) => {
    setNotice({ message, before: profile, after: next });
    // An open recorder may be editing a binding this change removed.
    setEditing(null);
    setConfirmingReset(false);
    onProfileChange(next);
  };

  const applyBindings = (bindings: Binding[], message: string) => {
    applyProfile(profileFromBindings(registry, bindings, profile.id), message);
  };

  // For changes that remove the button that was just pressed, which would drop keyboard focus.
  const focusNotice = () => {
    openerRef.current = null;
    queueMicrotask(() => noticeRef.current?.focus({ preventScroll: true }));
  };

  // Undo is only offered while the profile is still the one this change produced.
  const canUndo = notice !== null && sameProfile(notice.after, profile);

  const titleOf = (actionId: string) => actionById.get(actionId)?.title ?? actionId;

  const openRecorder = (actionId: string, bindingId?: string) => {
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

  const saveBinding = (
    actionId: string,
    bindingId: string | undefined,
    sequence: KeyStroke[],
    replacedBindingIds: readonly string[],
  ) => {
    const replaced = new Set(replacedBindingIds);
    const kept = effectiveBindings.filter((binding) => !replaced.has(binding.id));
    const takenFrom = [
      ...new Set(
        effectiveBindings
          .filter((binding) => replaced.has(binding.id))
          .map((binding) => titleOf(binding.action)),
      ),
    ];
    const message =
      `${titleOf(actionId)} now uses ${displaySequence(sequence, layoutLabels)}.` +
      (takenFrom.length ? ` Removed it from ${takenFrom.join(", ")}.` : "");
    if (bindingId) {
      if (!bindingById.has(bindingId)) {
        return;
      }
      applyBindings(
        kept.map((binding) =>
          binding.id === bindingId ? { ...binding, sequence: structuredClone(sequence) } : binding,
        ),
        message,
      );
      setSelectedBindingId(bindingId);
    } else {
      const binding: Binding = {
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

  const removeBinding = (binding: Binding) => {
    applyBindings(
      effectiveBindings.filter((candidate) => candidate.id !== binding.id),
      `Removed ${displaySequence(binding.sequence, layoutLabels)} from ${titleOf(binding.action)}.`,
    );
    if (selectedBindingId === binding.id) {
      setSelectedBindingId(undefined);
    }
    focusNotice();
  };

  const resetAction = (action: ActionDefinition) => {
    const otherBindings = effectiveBindings.filter((binding) => binding.action !== action.id);
    const defaults = (action.defaults ?? []).map((binding) => structuredClone(binding));
    applyBindings(
      [...otherBindings, ...defaults],
      `${action.title} is back to its default shortcut.`,
    );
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

  return (
    <div
      className={[
        "ib-editor",
        presentation !== "split" ? `ib-editor-${presentation}` : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="ib-toolbar" aria-label="Keybinding filters">
        <label className="ib-search">
          <span>Search actions or shortcuts</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Save, Ctrl+S, timeline…"
          />
        </label>
        <div className="ib-shortcut-filter">
          <button
            type="button"
            onClick={(event) => {
              openerRef.current = event.currentTarget;
              setEditing(null);
              setShortcutRecorderOpen(true);
            }}
          >
            {shortcutFilter.length
              ? `Showing ${displaySequence(shortcutFilter, layoutLabels)}`
              : "Find by pressing keys"}
          </button>
          {shortcutFilter.length > 0 && (
            <button
              type="button"
              onClick={() => setShortcutFilter([])}
              aria-label="Clear shortcut filter"
            >
              Clear
            </button>
          )}
        </div>
        <button
          type="button"
          className="ib-filters-toggle"
          aria-expanded={mobileFiltersOpen}
          aria-controls="ib-advanced-filters"
          onClick={() => setMobileFiltersOpen((open) => !open)}
        >
          Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
        <div
          id="ib-advanced-filters"
          className={["ib-filter-grid", mobileFiltersOpen ? "is-open" : ""]
            .filter(Boolean)
            .join(" ")}
        >
          <FilterSelect
            label="Category"
            value={category}
            onChange={setCategory}
            options={categories}
          />
          <FilterSelect
            label="Works in"
            value={context}
            onChange={setContext}
            options={contexts}
            optionLabel={contextLabel}
          />
          <FilterSelect
            label="Device"
            value={device}
            onChange={(value) => setDevice(value as "all" | DeviceClass)}
            options={devices}
          />
          <FilterSelect
            label="Changed"
            value={changedFilter}
            onChange={(value) => setChangedFilter(value as ChangedFilter)}
            options={["changed", "default"]}
            optionLabel={(option) => (option === "changed" ? "Changed by you" : "Still default")}
          />
          <FilterSelect
            label="Conflict"
            value={conflictFilter}
            onChange={(value) => setConflictFilter(value as ConflictFilter)}
            options={["none", ...conflictKinds]}
            optionLabel={(option) =>
              option === "none" ? "No conflict" : conflictLabel(option as ConflictKind)
            }
          />
        </div>
        <div className="ib-toolbar-actions">
          {keyboardFilter && (
            <button type="button" onClick={() => setKeyboardFilter(null)}>
              Clear keyboard filter: {keyboardLabelForCode(keyboardFilter.code, layoutLabels)}
            </button>
          )}
          <button
            type="button"
            disabled={profile.patches.length === 0}
            aria-expanded={confirmingReset}
            onClick={(event) => {
              openerRef.current = event.currentTarget;
              setConfirmingReset(true);
            }}
          >
            Reset all
          </button>
          <button type="button" onClick={() => setTransferOpen((open) => !open)}>
            Import / export
          </button>
        </div>
      </div>

      {confirmingReset && profile.patches.length > 0 && (
        <div className="ib-confirm" role="group" aria-label="Confirm reset">
          <p>Put every shortcut back to its default? Your changes will be lost.</p>
          <button
            type="button"
            onClick={() => {
              applyProfile({ id: profile.id, patches: [] }, "All shortcuts are back to default.");
              focusNotice();
            }}
          >
            Yes, reset every shortcut
          </button>
          <button
            type="button"
            autoFocus
            className="ib-primary-button"
            onClick={() => {
              setConfirmingReset(false);
              returnToOpener();
            }}
          >
            Keep my changes
          </button>
        </div>
      )}

      <div
        ref={noticeRef}
        tabIndex={-1}
        role="status"
        className={notice ? "ib-notice" : "ib-visually-hidden"}
      >
        {notice && (
          <>
            <span>{notice.message}</span>
            {canUndo && (
              <button
                type="button"
                onClick={() => {
                  applyProfile(notice.before, "Change undone.");
                  focusNotice();
                }}
              >
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                returnToOpener();
              }}
            >
              Close
            </button>
          </>
        )}
      </div>

      {!report.valid && (
        <section className="ib-diagnostics" aria-labelledby="ib-validation-heading">
          <h2 id="ib-validation-heading">Configuration needs attention</h2>
          <ul>
            {report.diagnostics.map((diagnostic, index) => (
              <li key={`${diagnostic.kind}-${diagnostic.bindingId ?? ""}-${index}`}>
                {diagnostic.kind}
                {diagnostic.actionId ? ` · action ${diagnostic.actionId}` : ""}
                {diagnostic.bindingId ? ` · binding ${diagnostic.bindingId}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {transferOpen && (
        <ProfileTransfer
          compiledRegistry={compiled}
          profile={profile}
          onApply={(next) => {
            applyProfile(next, "Imported shortcuts are in use.");
            setTransferOpen(false);
          }}
          onClose={() => setTransferOpen(false)}
        />
      )}

      {shortcutRecorderOpen && (
        <BindingRecorder
          title="Find an action by its shortcut"
          initialSequence={shortcutFilter}
          allBindings={effectiveBindings}
          allConflicts={conflicts}
          actions={actionById}
          layoutLabels={layoutLabels}
          onCancel={closeRecorder}
          onSave={(sequence) => {
            setShortcutFilter(sequence);
            closeRecorder();
          }}
        />
      )}

      {editing && (
        <BindingRecorder
          key={`${editing.actionId}:${editing.bindingId ?? ""}`}
          title={`${editing.bindingId ? "Edit" : "Add"} binding for ${titleOf(editing.actionId)}`}
          initialSequence={editingSequence}
          allBindings={effectiveBindings}
          allConflicts={conflicts}
          actions={actionById}
          actionId={editing.actionId}
          existingBinding={editingBinding}
          when={whenForNewBinding(actionById.get(editing.actionId))}
          layoutLabels={layoutLabels}
          onCancel={closeRecorder}
          onSave={(sequence, replacedBindingIds) =>
            saveBinding(editing.actionId, editing.bindingId, sequence, replacedBindingIds)
          }
        />
      )}

      <div className="ib-workspace">
        {presentation !== "keyboard" && (
          <div className="ib-table" role="table" aria-label="Keybindings">
            <div className="ib-table-head" role="row">
              <span role="columnheader">Action</span>
              <span role="columnheader">Shortcuts</span>
              <span role="columnheader">Details</span>
            </div>
            {groups.map(([group, actions]) => (
              <div role="rowgroup" key={group} aria-label={group}>
                <div className="ib-group-heading" role="row">
                  <span role="rowheader">{group}</span>
                </div>
                {actions.map((action) => {
                  const metadata = actionIndex.get(action.id);
                  const bindings = metadata?.bindings ?? [];
                  const changed = metadata?.changed ?? false;
                  const canAddKeyboard = (action.allowedDevices ?? []).includes("keyboard");
                  const actionSelected = selectedActionId === action.id;
                  const subcategory = (action.categoryPath ?? []).slice(1).join(" / ");
                  return (
                    <div
                      className={["ib-row", actionSelected ? "is-selected" : ""]
                        .filter(Boolean)
                        .join(" ")}
                      role="row"
                      key={action.id}
                      onClick={() => {
                        setSelectedActionId(action.id);
                        if (presentation === "split" && keyboardScope === "visible") {
                          setKeyboardScope("selectedAction");
                        }
                      }}
                    >
                      <div className="ib-action" role="cell">
                        <div className="ib-action-title-line">
                          <strong>{action.title}</strong>
                          {changed && <span className="ib-state-label">Changed</span>}
                        </div>
                        {action.description && <p>{action.description}</p>}
                        {subcategory && <span className="ib-muted">{subcategory}</span>}
                      </div>
                      <div className="ib-binding-list" role="cell">
                        {bindings.length === 0 && <span className="ib-muted">No shortcut</span>}
                        {bindings.map((binding) => (
                          <BindingEntry
                            key={binding.id}
                            binding={binding}
                            actionTitle={action.title}
                            layoutLabels={layoutLabels}
                            selected={selectedBindingId === binding.id}
                            conflicts={conflictsByBinding.get(binding.id) ?? []}
                            bindingById={bindingById}
                            actionById={actionById}
                            onSelect={() => {
                              setSelectedActionId(action.id);
                              setSelectedBindingId(binding.id);
                              if (presentation === "split") {
                                setKeyboardScope("selectedAction");
                              }
                            }}
                            onEdit={
                              binding.sequence.every(isKeyStroke)
                                ? () => openRecorder(action.id, binding.id)
                                : undefined
                            }
                            onRemove={() => removeBinding(binding)}
                          />
                        ))}
                        <button
                          type="button"
                          disabled={!canAddKeyboard}
                          aria-label={`Add binding for ${action.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            openRecorder(action.id);
                          }}
                        >
                          Add binding
                        </button>
                      </div>
                      <div className="ib-details" role="cell">
                        {changed && (
                          <button
                            type="button"
                            aria-label={`Reset action ${action.title}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              resetAction(action);
                            }}
                          >
                            Reset action
                          </button>
                        )}
                        <details onClick={(event) => event.stopPropagation()}>
                          <summary aria-label={`More about ${action.title}`}>More</summary>
                          <span>Id: {action.id}</span>
                          <span>
                            Holding the key:{" "}
                            {action.repeatPolicy === "allow" ? "repeats it" : "runs it once"}
                          </span>
                          <span>Devices: {(action.allowedDevices ?? []).join(", ") || "none"}</span>
                          {action.provenance && (
                            <span>
                              Comes from: {action.provenance.source}
                              {action.provenance.version ? ` ${action.provenance.version}` : ""}
                            </span>
                          )}
                        </details>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {filteredActions.length === 0 && (
          <div className="ib-empty">
            <p>No action matches your search and filters.</p>
            <button type="button" onClick={clearFilters}>
              Show all actions
            </button>
          </div>
        )}

        {presentation !== "list" && (
          <aside className="ib-keyboard-panel" aria-labelledby="ib-keyboard-heading">
            <div className="ib-keyboard-panel-heading">
              <div>
                <h2 id="ib-keyboard-heading">Keyboard overview</h2>
                <p>
                  Colored keys are taken. Click one to see what it does and change it. The letters
                  follow your keyboard layout where the browser reports it.
                </p>
              </div>
              <label>
                Show
                <select
                  value={keyboardScope}
                  onChange={(event) => setKeyboardScope(event.target.value as KeyboardScope)}
                >
                  <option value="visible">All listed actions</option>
                  <option value="selectedAction">Selected action</option>
                  <option value="context">Actions in the “Works in” filter</option>
                  <option value="conflicts">Conflicts only</option>
                </select>
              </label>
            </div>
            <div className="ib-keyboard-selection" aria-live="polite">
              <strong>{selectedAction?.title ?? "No action selected"}</strong>
              {!selectedAction && <span>Click a colored key below.</span>}
              {selectedBinding && (
                <span>
                  {displaySequence(selectedBinding.sequence, layoutLabels)} ·{" "}
                  {whenLabel(selectedBinding.when)}
                </span>
              )}
              {keyboardFilter && keyboardFilter.bindingIds.length > 1 && (
                <div className="ib-keyboard-choices">
                  <span>
                    {keyboardLabelForCode(keyboardFilter.code, layoutLabels)} is also part of:
                  </span>
                  {keyboardFilter.bindingIds.map((id) => {
                    const binding = bindingById.get(id);
                    return binding && id !== selectedBindingId ? (
                      <button
                        type="button"
                        key={id}
                        onClick={() => {
                          setSelectedActionId(binding.action);
                          setSelectedBindingId(id);
                        }}
                      >
                        {titleOf(binding.action)}{" "}
                        <kbd>{displaySequence(binding.sequence, layoutLabels)}</kbd>
                      </button>
                    ) : null;
                  })}
                </div>
              )}
              {selectedAction && (
                <div
                  className="ib-keyboard-selection-actions"
                  aria-label="Selected shortcut actions"
                >
                  {selectedBinding?.sequence.every(isKeyStroke) && (
                    <button
                      type="button"
                      onClick={() => openRecorder(selectedAction.id, selectedBinding.id)}
                    >
                      Edit binding
                    </button>
                  )}
                  {selectedBinding && (
                    <button type="button" onClick={() => removeBinding(selectedBinding)}>
                      Remove binding
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!selectedActionSupportsKeyboard}
                    onClick={() => openRecorder(selectedAction.id)}
                  >
                    Add binding
                  </button>
                  {selectedActionChanged && (
                    <button type="button" onClick={() => resetAction(selectedAction)}>
                      Reset action
                    </button>
                  )}
                </div>
              )}
            </div>
            <KeyboardView
              bindings={effectiveBindings}
              conflicts={conflicts}
              selectedActionId={selectedActionId}
              selectedBindingId={selectedBindingId}
              scope={keyboardScope}
              context={context === "all" ? undefined : context}
              visibleActionIds={visibleActionIds}
              layoutLabels={layoutLabels}
              onKeyInspect={(code, bindingIds) => {
                setKeyboardFilter(bindingIds.length ? { code, bindingIds } : null);
                const first = bindingIds[0] ? bindingById.get(bindingIds[0]) : undefined;
                if (first) {
                  setSelectedBindingId(first.id);
                  setSelectedActionId(first.action);
                } else {
                  setSelectedBindingId(undefined);
                  setSelectedActionId(undefined);
                }
              }}
            />
            <p className="ib-keyboard-swipe">Swipe the keyboard sideways to see the rest of it.</p>
            <KeyboardLegend />
          </aside>
        )}
      </div>
    </div>
  );
}

function sameProfile(left: Profile, right: Profile): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/** An added shortcut works where the action's default one does, not everywhere. */
function whenForNewBinding(action: ActionDefinition | undefined): WhenExpr {
  return structuredClone(action?.defaults?.[0]?.when ?? { op: "always" });
}

function groupByTopCategory(
  actions: readonly ActionDefinition[],
): readonly (readonly [string, readonly ActionDefinition[]])[] {
  const groups = new Map<string, ActionDefinition[]>();
  for (const action of actions) {
    const group = action.categoryPath?.[0] ?? "Other";
    const entries = groups.get(group);
    if (entries) {
      entries.push(action);
    } else {
      groups.set(group, [action]);
    }
  }
  return [...groups];
}

function BindingEntry({
  binding,
  actionTitle,
  layoutLabels,
  selected,
  conflicts,
  bindingById,
  actionById,
  onSelect,
  onEdit,
  onRemove,
}: {
  binding: Binding;
  actionTitle: string;
  layoutLabels: ReadonlyMap<string, string>;
  selected: boolean;
  conflicts: Conflict[];
  bindingById: ReadonlyMap<string, Binding>;
  actionById: ReadonlyMap<string, ActionDefinition>;
  onSelect: () => void;
  onEdit?: (() => void) | undefined;
  onRemove: () => void;
}) {
  const shortcut = displaySequence(binding.sequence, layoutLabels);
  return (
    <div
      className={["ib-binding", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      <div className="ib-binding-main">
        <button
          type="button"
          className="ib-binding-shortcut"
          aria-label={`${shortcut}, ${onEdit ? "change" : "select"} shortcut for ${actionTitle}`}
          title={onEdit ? "Click to change" : undefined}
          onClick={onEdit}
        >
          <kbd>{shortcut}</kbd>
        </button>
        <span className="ib-context">{whenLabel(binding.when)}</span>
        <button
          type="button"
          disabled={!onEdit}
          aria-label={`Edit ${shortcut} for ${actionTitle}`}
          title={onEdit ? undefined : "Only keyboard shortcuts can be edited here."}
          onClick={onEdit}
        >
          Edit
        </button>
        <button
          type="button"
          aria-label={`Remove ${shortcut} from ${actionTitle}`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
      {conflicts.length > 0 && (
        <ul className="ib-conflicts">
          {conflicts.map((conflict) => {
            const otherId =
              conflict.leftBindingId === binding.id
                ? conflict.rightBindingId
                : conflict.leftBindingId;
            const other = bindingById.get(otherId);
            const otherAction = other ? actionById.get(other.action) : undefined;
            return (
              <li key={`${conflict.kind}-${otherId}`}>
                {conflictLabel(conflict.kind)} with {otherAction?.title ?? other?.action ?? otherId}
                {conflict.witnessContexts?.length
                  ? ` (${conflict.witnessContexts.map(contextLabel).join(", ")})`
                  : ""}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  optionLabel = capitalize,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  optionLabel?: (option: string) => string;
}) {
  return (
    <label className="ib-filter-select">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">All</option>
        {options.map((option) => (
          <option value={option} key={option}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </label>
  );
}

function categoryLabel(action: ActionDefinition): string {
  return (action.categoryPath ?? []).join(" / ");
}

function capitalize(value: string): string {
  return value.replace(/^./, (character) => character.toUpperCase());
}
