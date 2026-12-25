import {
  analyzeConflicts,
  analyzePlatformConflicts,
  type ActionDefinition,
  type Binding,
  type Conflict,
  type KeyStroke,
  type WhenExpr,
} from "@moritzbrantner/input-bindings";
import {
  isModifierOnlyKeyboardValue,
  keyboardEventToStroke,
  normalizeLogicalKey,
} from "@moritzbrantner/input-bindings-web";
import {
  DEFAULT_WEB_PLATFORM_CONFLICT_CATALOG,
  detectPlatformConflictEnvironment,
} from "@moritzbrantner/input-bindings-web/platform-conflicts";
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { displaySequence, displayStroke, whenLabel } from "./display.ts";
import { keyboardLabelForCode } from "./keyboard.ts";
import { KeyboardLegend, KeyboardView } from "./KeyboardView.tsx";
import { WorkbenchContext } from "./workbench-context.ts";
import { triageConflicts } from "./workbench-model.ts";

const MAX_STEPS = 4;
const PREVIEW_BINDING_ID = "__input-bindings-preview__";

function normalizeManualKeyValue(value: string, mode: "logical" | "physical"): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }

  let normalized = trimmed;
  if (mode === "logical") {
    normalized = normalizeLogicalKey(trimmed);
  } else if (/^[a-z]$/i.test(trimmed)) {
    normalized = `Key${trimmed.toUpperCase()}`;
  } else if (/^[0-9]$/.test(trimmed)) {
    normalized = `Digit${trimmed}`;
  }

  return isModifierOnlyKeyboardValue(normalized, mode) ? undefined : normalized;
}

function byLetter(
  stroke: KeyStroke,
  layoutLabels: ReadonlyMap<string, string> | undefined,
): KeyStroke {
  if (stroke.key.kind === "logical") {
    return stroke;
  }
  const label = keyboardLabelForCode(stroke.key.value, layoutLabels);
  return {
    ...stroke,
    key: { kind: "logical", value: label.length === 1 ? label.toLocaleLowerCase() : label },
  };
}

export function BindingRecorder({
  title,
  initialSequence,
  allBindings,
  allConflicts,
  actions,
  actionId,
  existingBinding,
  when,
  layoutLabels,
  onSave,
  onCancel,
}: {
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
}) {
  const declaredScenarios = useContext(WorkbenchContext)?.declaredScenarios ?? null;
  const [sequence, setSequence] = useState<KeyStroke[]>(() =>
    initialSequence.map((stroke) => structuredClone(stroke)),
  );
  const [mode, setMode] = useState<"logical" | "physical">(
    initialSequence[0]?.key.kind ?? "logical",
  );
  const [severalKeys, setSeveralKeys] = useState(initialSequence.length > 1);
  const [focused, setFocused] = useState(false);
  const [pressedCodes, setPressedCodes] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState("");
  const [manualKey, setManualKey] = useState("");
  const [manualModifiers, setManualModifiers] = useState<NonNullable<KeyStroke["modifiers"]>>({});
  const sectionRef = useRef<HTMLElement>(null);
  const captureRef = useRef<HTMLDivElement>(null);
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

  const previewBinding = useMemo<Binding | undefined>(() => {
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
    const own = analyzeConflicts(candidates).filter(
      (conflict) =>
        conflict.leftBindingId === previewBinding.id ||
        conflict.rightBindingId === previewBinding.id,
    );
    const { attention, settled } = triageConflicts(candidates, own, declaredScenarios);
    const others = (conflicts: readonly Conflict[]) => {
      const ids = new Set(
        conflicts.flatMap(({ leftBindingId, rightBindingId }) => [leftBindingId, rightBindingId]),
      );
      return allBindings.filter(
        (binding) => binding.id !== previewBinding.id && ids.has(binding.id),
      );
    };
    return { clashes: others(attention), shared: others(settled) };
  }, [allBindings, declaredScenarios, previewBinding]);

  const reserved = useMemo(
    () =>
      previewBinding
        ? analyzePlatformConflicts(
            // The catalog names letters, so a key position is looked up by the letter it types.
            [
              {
                ...previewBinding,
                sequence: sequence.map((stroke) => byLetter(stroke, layoutLabels)),
              },
            ],
            DEFAULT_WEB_PLATFORM_CONFLICT_CATALOG,
            detectPlatformConflictEnvironment(navigator),
          ).filter(({ kind }) => kind !== "altGraphSensitive" && kind !== "imeSensitive")
        : [],
    [layoutLabels, previewBinding, sequence],
  );

  const actionTitle = (binding: Binding) => actions.get(binding.action)?.title ?? binding.action;
  const shown = (value: readonly KeyStroke[]) => displaySequence(value, layoutLabels);
  const clashingTitles = [...new Set(overlaps.clashes.map(actionTitle))].join(", ");

  const normalizedManualKey = normalizeManualKeyValue(manualKey, mode);
  const manualStroke: KeyStroke | undefined = normalizedManualKey
    ? {
        key: { kind: mode, value: normalizedManualKey },
        modifiers: { ...manualModifiers },
      }
    : undefined;

  const accept = (next: KeyStroke[]) => {
    startsOver.current = false;
    setSequence(next);
    setFeedback(`${shown(next)}. Not saved yet.`);
  };

  const applyManualStroke = (replace: boolean) => {
    if (!manualStroke) {
      return;
    }
    accept(replace ? [manualStroke] : [...sequence, manualStroke].slice(0, MAX_STEPS));
    setManualKey("");
  };

  const onCaptureKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    // Tab moves on and Escape cancels, so the recorder never holds a keyboard user captive.
    if (plain && (event.key === "Tab" || (event.key === "Escape" && !event.shiftKey))) {
      return;
    }
    if (event.code) {
      setPressedCodes((current) =>
        current.has(event.code) ? current : new Set([...current, event.code]),
      );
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
    } else if (sequence.length < MAX_STEPS) {
      accept([...sequence, stroke]);
    } else {
      setFeedback(`A shortcut can have at most ${MAX_STEPS} keys in a row.`);
    }
  };

  const onCaptureKeyUp = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    setPressedCodes((current) => {
      const next = new Set(current);
      next.delete(event.code);
      return next;
    });
  };

  const onSectionKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const inField =
      event.target instanceof Element && event.target.matches("input:not([type=checkbox]), select");
    if (event.key === "Escape" && !inField && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  const removeSteps = (next: KeyStroke[]) => {
    startsOver.current = next.length === 0;
    setSequence(next);
    setFeedback(next.length ? `${shown(next)}. Not saved yet.` : "Cleared. Press a new shortcut.");
    captureRef.current?.focus();
  };

  return (
    <section
      ref={sectionRef}
      className="ib-recorder"
      aria-labelledby="ib-recorder-title"
      onKeyDown={onSectionKeyDown}
    >
      <div className="ib-recorder-heading">
        <div>
          <h2 id="ib-recorder-title">{title}</h2>
          {previewBinding && (
            <p className="ib-recorder-hint">Works in: {whenLabel(previewBinding.when)}</p>
          )}
        </div>
        <label>
          Match by
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value as "logical" | "physical")}
          >
            <option value="logical">Letter on the key</option>
            <option value="physical">Position on the keyboard</option>
          </select>
        </label>
      </div>

      <div className="ib-recorder-grid">
        <div>
          <div
            ref={captureRef}
            className={["ib-capture", focused ? "is-listening" : ""].filter(Boolean).join(" ")}
            tabIndex={0}
            role="application"
            aria-label="Shortcut recorder"
            aria-describedby={hintId}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setPressedCodes(new Set());
            }}
            onKeyDown={onCaptureKeyDown}
            onKeyUp={onCaptureKeyUp}
          >
            <span className="ib-capture-status">
              {focused ? "Listening: press the new shortcut" : "Paused: click here to record a key"}
            </span>
            <strong>{sequence.length > 0 ? shown(sequence) : "No shortcut yet"}</strong>
          </div>
          <p className="ib-recorder-hint" id={hintId}>
            Escape cancels and Tab leaves the recorder. To use either of them as a shortcut, type it
            below.
          </p>
          <p className="ib-visually-hidden" aria-live="polite">
            {feedback}
          </p>

          <label className="ib-recorder-several">
            <input
              type="checkbox"
              checked={severalKeys}
              onChange={(event) => {
                setSeveralKeys(event.target.checked);
                if (!event.target.checked) {
                  setSequence((current) => current.slice(0, 1));
                }
              }}
            />
            Several keys one after another (up to {MAX_STEPS})
          </label>

          {overlaps.clashes.length > 0 && (
            <div className="ib-recorder-conflicts" role="status">
              <strong>{shown(sequence)} is already used by:</strong>
              <ul>
                {overlaps.clashes.map((binding) => (
                  <li key={binding.id}>
                    {actionTitle(binding)} ({whenLabel(binding.when)})
                  </li>
                ))}
              </ul>
              <p>If you keep both, the app cannot tell which one you mean.</p>
            </div>
          )}
          {overlaps.shared.length > 0 && (
            <p className="ib-recorder-note">
              Overlaps with{" "}
              {overlaps.shared
                .map((binding) => `${actionTitle(binding)} (${whenLabel(binding.when)})`)
                .join(", ")}
              . That is fine: the app can tell them apart.
            </p>
          )}
          {reserved.map((entry) => (
            <p className="ib-recorder-note is-warning" key={entry.ruleId ?? entry.title}>
              {entry.title} with this shortcut, so it may never reach the app.
            </p>
          ))}

          <div className="ib-recorder-actions">
            {overlaps.clashes.length > 0 ? (
              <>
                <button
                  type="button"
                  className="ib-primary-button"
                  onClick={() =>
                    onSave(
                      sequence,
                      overlaps.clashes.map((binding) => binding.id),
                    )
                  }
                >
                  Replace: take it from {clashingTitles}
                </button>
                <button type="button" onClick={() => onSave(sequence, [])}>
                  Keep both
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ib-primary-button"
                disabled={sequence.length === 0}
                onClick={() => onSave(sequence, [])}
              >
                Save
              </button>
            )}
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
            {sequence.length > 1 && (
              <button type="button" onClick={() => removeSteps(sequence.slice(0, -1))}>
                Remove last key
              </button>
            )}
            <button type="button" disabled={sequence.length === 0} onClick={() => removeSteps([])}>
              Clear
            </button>
          </div>

          <section className="ib-manual-binding" aria-label="Manual shortcut entry">
            <div className="ib-manual-binding-heading">
              <strong>Or type it</strong>
              <span>For touch screens, and for Tab and Escape.</span>
            </div>
            <div className="ib-manual-binding-grid">
              <label className="ib-manual-key">
                <span>{mode === "physical" ? "Key position" : "Key"}</span>
                <input
                  type="text"
                  value={manualKey}
                  list={manualKeyListId}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={
                    mode === "physical" ? "KeyW, Space, ArrowLeft…" : "s, Escape, Enter…"
                  }
                  aria-label="Manual key or code"
                  onChange={(event) => setManualKey(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && manualStroke) {
                      event.preventDefault();
                      applyManualStroke(true);
                    }
                  }}
                />
                <datalist id={manualKeyListId}>
                  <option value="Escape" />
                  <option value="Enter" />
                  <option value="Tab" />
                  <option value="Space" />
                  <option value="Backspace" />
                  <option value="Delete" />
                  <option value="ArrowUp" />
                  <option value="ArrowDown" />
                  <option value="ArrowLeft" />
                  <option value="ArrowRight" />
                  <option value="Home" />
                  <option value="End" />
                </datalist>
              </label>
              <fieldset className="ib-manual-modifiers">
                <legend>Held at the same time</legend>
                {(["ctrl", "alt", "shift", "meta", "altGraph"] as const).map((modifier) => (
                  <label key={modifier}>
                    <input
                      type="checkbox"
                      checked={Boolean(manualModifiers[modifier])}
                      onChange={(event) =>
                        setManualModifiers((current) => ({
                          ...current,
                          [modifier]: event.target.checked || undefined,
                        }))
                      }
                    />
                    <span>
                      {
                        {
                          ctrl: "Ctrl",
                          meta: "Meta",
                          altGraph: "AltGraph",
                          alt: "Alt",
                          shift: "Shift",
                        }[modifier]
                      }
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="ib-manual-binding-actions">
              <button
                type="button"
                disabled={!manualStroke}
                onClick={() => applyManualStroke(true)}
              >
                {manualStroke
                  ? `Set shortcut to ${displayStroke(manualStroke, layoutLabels)}`
                  : "Set shortcut"}
              </button>
              {severalKeys && (
                <button
                  type="button"
                  disabled={!manualStroke || sequence.length >= MAX_STEPS}
                  onClick={() => applyManualStroke(false)}
                >
                  Add as next key
                </button>
              )}
            </div>
          </section>
        </div>

        <div className="ib-recorder-keyboard">
          <h3>Keys already in use</h3>
          <KeyboardView
            bindings={allBindings}
            conflicts={allConflicts}
            selectedActionId={actionId}
            selectedBindingId={existingBinding?.id}
            scope="visible"
            pressedCodes={pressedCodes}
            highlightedSequence={sequence}
            layoutLabels={layoutLabels}
          />
          <KeyboardLegend />
        </div>
      </div>
    </section>
  );
}
