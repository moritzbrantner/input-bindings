import {
  applyConflictRepair,
  compileActionRegistry,
  explainResolutionWithContextStack,
  validateCompiledRegistry,
  type ActionDefinition,
  type ActionRegistry,
  type Binding,
  type ConflictRepair,
  type Profile,
  type RegistryValidationReport,
  type ResolutionTrace,
} from "@moritzbrantner/input-bindings";
import { keyboardEventToStroke } from "@moritzbrantner/input-bindings-web";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { ConflictRepairPanel } from "./ConflictRepairPanel.tsx";
import { displaySequence } from "./display.ts";
import { KeyboardView, KeybindingEditor } from "./index.tsx";
import { KeyContextMap } from "./KeyContextMap.tsx";
import type {
  MobileActionInputEvent,
  MobileAnalogInputEvent,
  MobileGestureRuntime,
} from "./MobileControlsRuntimeSurface.tsx";
import {
  createStarterMobileControlsOverlay,
  MobileControlsView,
  type MobileAnalogActionOption,
  type MobileControlsOverlay,
} from "./MobileControlsView.tsx";
import { profileFromBindings } from "./model.ts";
import { ResolutionInspector, type ResolutionHistoryEntry } from "./ResolutionInspector.tsx";
import { useKeyboardLayoutLabels } from "./useKeyboardLayoutLabels.ts";
import { WorkbenchContext, type WorkbenchContextValue } from "./workbench-context.ts";
import {
  bindingsForScenario,
  deriveContextScenarios,
  scenarioContextFacts,
  triageConflicts,
  type InputBindingsContextScenario,
  type InputBindingsKeyboardMode,
} from "./workbench-model.ts";

export type {
  InputBindingsContextScenario,
  InputBindingsKeyboardMode,
  KeyContextBranch,
  KeyContextFilter,
  KeyContextNode,
  KeyContextOutcome,
  KeyContextShadowReason,
} from "./workbench-model.ts";
export {
  buildKeyContextMap,
  filterKeyContextMap,
  keyContextActions,
  keyContextVaries,
} from "./workbench-model.ts";
export { KeyContextMap, type KeyContextMapProps } from "./KeyContextMap.tsx";
export { createStarterMobileControlsOverlay, MobileControlsView } from "./MobileControlsView.tsx";
export { MobileControlsRuntimeSurface } from "./MobileControlsRuntimeSurface.tsx";
export type {
  MobileAnalogActionOption,
  MobileControlKind,
  MobileControlsOrientation,
  MobileControlsOverlay,
  MobileControlsViewProps,
  MobileOverlayControl,
} from "./MobileControlsView.tsx";
export type {
  MobileActionInputEvent,
  MobileAnalogInputEvent,
  MobileAxis2D,
  MobileControlsRuntimeSurfaceProps,
  MobileGestureInputEvent,
  MobileGestureRuntime,
  MobileGestureStrokeEvent,
} from "./MobileControlsRuntimeSurface.tsx";

export type InputBindingsWorkbenchView =
  | "bindings"
  | "conflicts"
  | "keyboard"
  | "keymap"
  | "preview";
export type InputBindingsWorkbenchMode = "shortcuts" | "conflicts" | "keymap" | "preview";
export type InputBindingsWorkbenchPresentation = "list" | "keyboard" | "mobile";

export type InputBindingsWorkbenchProps = {
  registry: ActionRegistry;
  profile: Profile;
  onProfileChange: (profile: Profile) => void;
  contextScenarios?: readonly InputBindingsContextScenario[];
  title?: string;
  description?: string;
  initialView?: InputBindingsWorkbenchView;
  initialMode?: InputBindingsWorkbenchMode;
  initialPresentation?: InputBindingsWorkbenchPresentation;
  mobileOverlay?: MobileControlsOverlay;
  mobileAnalogActions?: readonly MobileAnalogActionOption[];
  onMobileOverlayChange?: (overlay: MobileControlsOverlay) => void;
  onMobileActionInput?: (event: MobileActionInputEvent) => void;
  onMobileAnalogInput?: (event: MobileAnalogInputEvent) => void;
  mobileGestureRuntime?: MobileGestureRuntime;
  className?: string;
};

const DEFAULT_SCENARIO: InputBindingsContextScenario = {
  id: "global",
  label: "Global",
  activeContexts: [],
  stack: [],
  defaultKeyboardMode: "logical",
};

const DEFAULT_MOBILE_OVERLAY = createStarterMobileControlsOverlay();
const COMPACT_PRESENTATION_QUERY = "(max-width: 620px)";

export function InputBindingsWorkbench({
  registry,
  profile,
  onProfileChange,
  contextScenarios,
  title = "Controls",
  description = "Change, check and try your shortcuts.",
  initialView = "bindings",
  initialMode,
  initialPresentation,
  mobileOverlay = DEFAULT_MOBILE_OVERLAY,
  mobileAnalogActions,
  onMobileOverlayChange,
  onMobileActionInput,
  onMobileAnalogInput,
  mobileGestureRuntime,
  className,
}: InputBindingsWorkbenchProps) {
  const compiledRegistry = useMemo(() => compileActionRegistry(registry), [registry]);
  const report = useMemo(
    () => validateCompiledRegistry(compiledRegistry, profile),
    [compiledRegistry, profile],
  );
  const effectiveBindings = report.effectiveBindings;
  const actionById = useMemo(
    () => new Map(registry.actions.map((action) => [action.id, action])),
    [registry],
  );
  const bindingById = useMemo(
    () => new Map(effectiveBindings.map((binding) => [binding.id, binding])),
    [effectiveBindings],
  );
  const scenarios = useMemo(
    () =>
      contextScenarios && contextScenarios.length > 0
        ? contextScenarios.map((scenario) => cloneScenario(scenario))
        : deriveContextScenarios(effectiveBindings),
    [contextScenarios, effectiveBindings],
  );
  const layoutLabels = useKeyboardLayoutLabels();
  const workbench = useMemo<WorkbenchContextValue>(
    () => ({
      declaredScenarios: contextScenarios && contextScenarios.length > 0 ? contextScenarios : null,
      layoutLabels,
    }),
    [contextScenarios, layoutLabels],
  );
  const openConflicts = useMemo(
    () =>
      triageConflicts(effectiveBindings, report.conflicts, workbench.declaredScenarios).attention,
    [effectiveBindings, report.conflicts, workbench.declaredScenarios],
  );
  const [repaired, setRepaired] = useState<{ label: string; before: Profile } | null>(null);
  const repairedRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<InputBindingsWorkbenchMode>(
    initialMode ?? modeForView(initialView),
  );
  const [presentation, setPresentation] = useState<InputBindingsWorkbenchPresentation>(
    initialPresentation ?? (initialView === "keyboard" ? "keyboard" : "list"),
  );
  const compactLayout = useCompactControlsLayout();
  const touchControlsAvailable = useTouchControlsAvailability();
  const visibleMode = mode;
  const visiblePresentation = presentation;
  const [scenarioId, setScenarioId] = useState(() => scenarios[0]?.id ?? DEFAULT_SCENARIO.id);
  const scenario =
    scenarios.find((candidate) => candidate.id === scenarioId) ?? scenarios[0] ?? DEFAULT_SCENARIO;
  const [keyboardMode, setKeyboardMode] = useState<InputBindingsKeyboardMode>(
    scenario.defaultKeyboardMode ?? "logical",
  );

  useEffect(() => {
    if (!scenarios.some((candidate) => candidate.id === scenarioId)) {
      setScenarioId(scenarios[0]?.id ?? DEFAULT_SCENARIO.id);
    }
  }, [scenarioId, scenarios]);

  useEffect(() => {
    setKeyboardMode(scenario.defaultKeyboardMode ?? "logical");
  }, [scenario.id, scenario.defaultKeyboardMode]);

  const activeBindings = useMemo(
    () => bindingsForScenario(effectiveBindings, scenario),
    [effectiveBindings, scenario],
  );
  const activeContexts = useMemo(() => scenarioContextFacts(scenario), [scenario]);

  const applyRepair = (repair: ConflictRepair, label: string) => {
    const bindings = applyConflictRepair(effectiveBindings, repair);
    setRepaired({ label, before: profile });
    onProfileChange(profileFromBindings(registry, bindings, profile.id));
    // The pressed option disappears with its conflict, so keep the keyboard user in place.
    queueMicrotask(() => repairedRef.current?.focus());
  };

  const changeMode = (next: InputBindingsWorkbenchMode) => {
    setRepaired(null);
    setMode(next);
  };

  return (
    <WorkbenchContext value={workbench}>
      <section className={["ib-workbench", className].filter(Boolean).join(" ")}>
        <header className="ib-workbench-header">
          <div>
            <h1>{title}</h1>
            <p>{description}</p>
            <p className="ib-workbench-summary">
              {registry.actions.length} actions · {effectiveBindings.length} shortcuts ·{" "}
              {openConflicts.length} conflict{openConflicts.length === 1 ? "" : "s"}
            </p>
          </div>
          <WorkbenchTabs
            mode={visibleMode}
            compact={compactLayout}
            conflictCount={openConflicts.length}
            onChange={changeMode}
          />
        </header>

        {visibleMode === "shortcuts" && (
          <div
            id="ib-workbench-panel-shortcuts"
            role="tabpanel"
            aria-labelledby="ib-workbench-tab-shortcuts"
            className="ib-workbench-panel"
          >
            <PresentationToolbar
              presentation={visiblePresentation}
              touchControlsAvailable={touchControlsAvailable}
              onChange={setPresentation}
            />
            {visiblePresentation === "mobile" ? (
              <MobileControlsView
                registry={registry}
                overlay={mobileOverlay}
                analogActions={mobileAnalogActions}
                onOverlayChange={onMobileOverlayChange}
                onActionInput={onMobileActionInput}
                onAnalogInput={onMobileAnalogInput}
                gestureRuntime={mobileGestureRuntime}
              />
            ) : (
              <KeybindingEditor
                registry={registry}
                profile={profile}
                onProfileChange={onProfileChange}
                compiledRegistry={compiledRegistry}
                presentation={visiblePresentation}
              />
            )}
          </div>
        )}

        {visibleMode === "conflicts" && (
          <div
            id="ib-workbench-panel-conflicts"
            role="tabpanel"
            aria-labelledby="ib-workbench-tab-conflicts"
            className="ib-workbench-panel"
          >
            <div
              ref={repairedRef}
              tabIndex={-1}
              role="status"
              className={repaired ? "ib-notice" : "ib-visually-hidden"}
            >
              {repaired && (
                <>
                  <span>Done: {repaired.label}.</span>
                  <button
                    type="button"
                    onClick={() => {
                      onProfileChange(repaired.before);
                      setRepaired(null);
                      queueMicrotask(() => repairedRef.current?.focus());
                    }}
                  >
                    Undo
                  </button>
                </>
              )}
            </div>
            <ConflictRepairPanel
              bindings={effectiveBindings}
              conflicts={report.conflicts}
              actions={actionById}
              scenarios={scenarios}
              onApplyRepair={applyRepair}
            />
          </div>
        )}

        {visibleMode === "keymap" && (
          <div
            id="ib-workbench-panel-keymap"
            role="tabpanel"
            aria-labelledby="ib-workbench-tab-keymap"
            className="ib-workbench-panel"
          >
            <KeyContextMap
              bindings={effectiveBindings}
              scenarios={scenarios}
              actions={actionById}
            />
          </div>
        )}

        {visibleMode === "preview" && (
          <div
            id="ib-workbench-panel-preview"
            role="tabpanel"
            aria-labelledby="ib-workbench-tab-preview"
            className="ib-workbench-panel"
          >
            <ScenarioToolbar
              scenarios={scenarios}
              scenario={scenario}
              onScenarioChange={setScenarioId}
              keyboardMode={keyboardMode}
              onKeyboardModeChange={setKeyboardMode}
            />
            <PreviewMode
              bindings={effectiveBindings}
              activeBindings={activeBindings}
              actions={actionById}
              bindingById={bindingById}
              conflicts={openConflicts}
              activeContexts={activeContexts}
              scenario={scenario}
              keyboardMode={keyboardMode}
            />
          </div>
        )}
      </section>
    </WorkbenchContext>
  );
}

function WorkbenchTabs({
  mode,
  compact,
  conflictCount,
  onChange,
}: {
  mode: InputBindingsWorkbenchMode;
  compact: boolean;
  conflictCount: number;
  onChange: (mode: InputBindingsWorkbenchMode) => void;
}) {
  const tabs: readonly { id: InputBindingsWorkbenchMode; label: string; description: string }[] = [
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
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activate = (index: number) => {
    const normalizedIndex = (index + tabs.length) % tabs.length;
    const tab = tabs[normalizedIndex];
    if (!tab) {
      return;
    }
    onChange(tab.id);
    queueMicrotask(() => tabRefs.current[normalizedIndex]?.focus());
  };

  return (
    <div className="ib-workbench-tabs" role="tablist" aria-label="Input settings tasks">
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(element) => {
            tabRefs.current[index] = element;
          }}
          id={`ib-workbench-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={mode === tab.id}
          aria-controls={`ib-workbench-panel-${tab.id}`}
          tabIndex={mode === tab.id ? 0 : -1}
          className={mode === tab.id ? "is-active" : undefined}
          title={tab.description}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => {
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
          }}
        >
          {tab.label}
          {tab.id === "conflicts" && conflictCount > 0 && (
            <span className="ib-tab-count" aria-hidden="true">
              {conflictCount}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function PresentationToolbar({
  presentation,
  touchControlsAvailable,
  onChange,
}: {
  presentation: InputBindingsWorkbenchPresentation;
  touchControlsAvailable: boolean;
  onChange: (presentation: InputBindingsWorkbenchPresentation) => void;
}) {
  return (
    <section className="ib-presentation-toolbar" aria-label="Shortcut presentation">
      <fieldset className="ib-mode-switch">
        <legend>Show as</legend>
        <button
          type="button"
          aria-pressed={presentation === "list"}
          className={presentation === "list" ? "is-active" : undefined}
          onClick={() => onChange("list")}
        >
          List
        </button>
        <button
          type="button"
          aria-pressed={presentation === "keyboard"}
          className={presentation === "keyboard" ? "is-active" : undefined}
          onClick={() => onChange("keyboard")}
        >
          Keyboard
        </button>
        {touchControlsAvailable && (
          <button
            type="button"
            aria-pressed={presentation === "mobile"}
            className={presentation === "mobile" ? "is-active" : undefined}
            onClick={() => onChange("mobile")}
          >
            Mobile controls
          </button>
        )}
      </fieldset>
    </section>
  );
}

function useCompactControlsLayout(): boolean {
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

function useTouchControlsAvailability(): boolean {
  // Touch support is a capability, not a device class. Width still controls only
  // layout, and keyboard configuration remains available on touch/hybrid devices.
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    setAvailable(navigator.maxTouchPoints > 0);
  }, []);

  return available;
}

function ScenarioToolbar({
  scenarios,
  scenario,
  onScenarioChange,
  keyboardMode,
  onKeyboardModeChange,
}: {
  scenarios: readonly InputBindingsContextScenario[];
  scenario: InputBindingsContextScenario;
  onScenarioChange: (id: string) => void;
  keyboardMode: InputBindingsKeyboardMode;
  onKeyboardModeChange: (mode: InputBindingsKeyboardMode) => void;
}) {
  return (
    <section className="ib-scenario-toolbar" aria-label="Preview context">
      <label>
        <span>Part of the app</span>
        <select value={scenario.id} onChange={(event) => onScenarioChange(event.target.value)}>
          {scenarios.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.label}
            </option>
          ))}
        </select>
      </label>
      <div className="ib-scenario-description">
        <strong>{scenario.label}</strong>
        <span>{scenario.description ?? "Try the shortcuts that work here."}</span>
      </div>
      <fieldset className="ib-mode-switch">
        <legend>Match keys by</legend>
        <button
          type="button"
          aria-pressed={keyboardMode === "logical"}
          className={keyboardMode === "logical" ? "is-active" : undefined}
          onClick={() => onKeyboardModeChange("logical")}
        >
          Letter
        </button>
        <button
          type="button"
          aria-pressed={keyboardMode === "physical"}
          className={keyboardMode === "physical" ? "is-active" : undefined}
          onClick={() => onKeyboardModeChange("physical")}
        >
          Position
        </button>
      </fieldset>
    </section>
  );
}

function PreviewMode({
  bindings,
  activeBindings,
  actions,
  bindingById,
  conflicts,
  activeContexts,
  scenario,
  keyboardMode,
}: {
  bindings: readonly Binding[];
  activeBindings: readonly Binding[];
  actions: ReadonlyMap<string, ActionDefinition>;
  bindingById: ReadonlyMap<string, Binding>;
  conflicts: RegistryValidationReport["conflicts"];
  activeContexts: ReadonlySet<string>;
  scenario: InputBindingsContextScenario;
  keyboardMode: InputBindingsKeyboardMode;
}) {
  const captureRef = useRef<HTMLDivElement>(null);
  const historyIdRef = useRef(0);
  const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
  const [capturing, setCapturing] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressedCodes, setPressedCodes] = useState<Set<string>>(() => new Set());
  const [sequence, setSequence] = useState<Binding["sequence"]>([]);
  const [trace, setTrace] = useState<ResolutionTrace>(() =>
    explainResolutionWithContextStack(bindings, [], activeContexts, scenario.stack ?? []),
  );
  const [history, setHistory] = useState<ResolutionHistoryEntry[]>([]);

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

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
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
    let nextTrace = explainResolutionWithContextStack(
      bindings,
      nextSequence,
      activeContexts,
      scenario.stack ?? [],
    );

    if (trace.resolution.kind === "pending" && nextTrace.resolution.kind === "none") {
      nextSequence = [stroke];
      nextTrace = explainResolutionWithContextStack(
        bindings,
        nextSequence,
        activeContexts,
        scenario.stack ?? [],
      );
    }

    setSequence(nextSequence);
    setTrace(nextTrace);
    historyIdRef.current += 1;
    const historyEntry: ResolutionHistoryEntry = {
      id: historyIdRef.current,
      normalized: displaySequence([stroke], layoutLabels),
      physicalCode: event.code || "Unidentified",
      result: resolutionHistoryLabel(nextTrace, actions, bindingById),
    };
    setHistory((current) => [historyEntry, ...current].slice(0, 8));
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLDivElement>) => {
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

  return (
    <div className="ib-preview-layout">
      <section
        ref={captureRef}
        className={["ib-preview-surface", capturing ? "is-capturing" : ""]
          .filter(Boolean)
          .join(" ")}
        tabIndex={capturing ? 0 : -1}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onFocus={(event) => setFocused(event.target === event.currentTarget)}
        onBlur={() => {
          setFocused(false);
          setPressedCodes(new Set());
        }}
        aria-label="Interactive keyboard shortcut preview"
      >
        <div className="ib-section-heading">
          <h2>Press a shortcut and see what it does</h2>
          <div className="ib-preview-actions">
            {!capturing ? (
              <button type="button" className="ib-primary-button" onClick={startCapture}>
                Start preview
              </button>
            ) : (
              <button type="button" onClick={stopCapture}>
                Stop preview
              </button>
            )}
            <button type="button" onClick={clearTrace}>
              Clear
            </button>
          </div>
        </div>

        <p className="ib-preview-instruction">{previewInstruction(capturing, focused)}</p>

        <ResolutionPanel
          resolution={trace.resolution}
          sequence={sequence}
          actions={actions}
          bindingById={bindingById}
          layoutLabels={layoutLabels}
        />

        <KeyboardView
          bindings={activeBindings}
          conflicts={conflicts}
          pressedCodes={pressedCodes}
          highlightedSequence={sequence.filter((stroke) => "key" in stroke)}
          layoutLabels={layoutLabels}
        />
        <p className="ib-reference-help">
          Colored keys do something here. Shortcuts your browser keeps for itself, such as closing a
          tab, never reach this page.
        </p>

        <details className="ib-preview-evidence">
          <summary>Why it did that, and recent keys</summary>
          <ResolutionInspector
            trace={trace}
            history={history}
            actions={actions}
            bindingById={bindingById}
          />
        </details>
      </section>
    </div>
  );
}

function previewInstruction(capturing: boolean, focused: boolean): string {
  if (!capturing) {
    return "Needs a keyboard. Choose Start preview, then press any shortcut.";
  }
  return focused
    ? "Listening. Press a shortcut, or Tab to get back to the buttons."
    : "Paused. Click this panel to go on.";
}

function ResolutionPanel({
  resolution,
  sequence,
  actions,
  bindingById,
  layoutLabels,
}: {
  resolution: ResolutionTrace["resolution"];
  sequence: Binding["sequence"];
  actions: ReadonlyMap<string, ActionDefinition>;
  bindingById: ReadonlyMap<string, Binding>;
  layoutLabels: ReadonlyMap<string, string> | undefined;
}) {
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
          ...new Set(
            resolution.bindingIds.map((bindingId) => {
              const binding = bindingById.get(bindingId);
              return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
            }),
          ),
        ];
        title = "Conflict: nothing happens";
        detail = `${pressed} is used by ${actionTitles.join(" and ")}. Settle it under Conflicts.`;
        tone = "ambiguous";
        break;
      }
      case "pending": {
        const continuationActions = [
          ...new Set(
            resolution.continuationBindingIds.map((bindingId) => {
              const binding = bindingById.get(bindingId);
              return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
            }),
          ),
        ];
        title = "Waiting for the next key";
        detail = `${pressed} starts a longer shortcut${continuationActions.length ? ` for ${continuationActions.join(", ")}` : ""}.`;
        tone = "pending";
        break;
      }
    }
  }

  return (
    <div className={`ib-resolution is-${tone}`} aria-live="polite">
      <span className="ib-resolution-label">Result</span>
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  );
}

function resolutionHistoryLabel(
  trace: ResolutionTrace,
  actions: ReadonlyMap<string, ActionDefinition>,
  bindingById: ReadonlyMap<string, Binding>,
): string {
  switch (trace.resolution.kind) {
    case "none":
      return "No action";
    case "resolved":
      return actions.get(trace.resolution.action)?.title ?? trace.resolution.action;
    case "pending":
      return "Waiting for the next key";
    case "ambiguous": {
      const actionNames = [
        ...new Set(
          trace.resolution.bindingIds.map((bindingId) => {
            const binding = bindingById.get(bindingId);
            return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
          }),
        ),
      ];
      return `Conflict: ${actionNames.join(", ")}`;
    }
  }
}

function cloneScenario(scenario: InputBindingsContextScenario): InputBindingsContextScenario {
  return {
    ...scenario,
    activeContexts: [...(scenario.activeContexts ?? [])],
    stack: (scenario.stack ?? []).map((layer) => ({ ...layer })),
  };
}

function modeForView(view: InputBindingsWorkbenchView | undefined): InputBindingsWorkbenchMode {
  if (view === "conflicts" || view === "keymap" || view === "preview") {
    return view;
  }
  return "shortcuts";
}
