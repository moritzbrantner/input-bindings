import {
  planConflictRepairs,
  type ActionDefinition,
  type Binding,
  type Conflict,
  type ConflictDisposition,
  type ConflictRepair,
} from "@moritzbrantner/input-bindings";
import { useContext, useMemo } from "react";

import { contextLabel, displaySequence, whenLabel } from "./display.ts";
import { WorkbenchContext } from "./workbench-context.ts";
import {
  assessConflictsInScenarios,
  triageConflicts,
  type ConflictScenarioAssessment,
  type InputBindingsContextScenario,
} from "./workbench-model.ts";

export type ConflictRepairPanelProps = {
  bindings: readonly Binding[];
  conflicts: readonly Conflict[];
  actions: ReadonlyMap<string, ActionDefinition>;
  scenarios?: readonly InputBindingsContextScenario[];
  /** `label` names the chosen option as the user read it. */
  onApplyRepair: (repair: ConflictRepair, label: string) => void;
};

const NO_SCENARIOS: readonly InputBindingsContextScenario[] = [];

export function ConflictRepairPanel({
  bindings,
  conflicts,
  actions,
  scenarios = NO_SCENARIOS,
  onApplyRepair,
}: ConflictRepairPanelProps) {
  const declaredScenarios = useContext(WorkbenchContext)?.declaredScenarios ?? null;
  const { attention, settled } = useMemo(
    () => triageConflicts(bindings, conflicts, declaredScenarios),
    [bindings, conflicts, declaredScenarios],
  );

  return (
    <section className="ib-conflict-workbench" aria-labelledby="ib-conflict-workbench-title">
      <div className="ib-section-heading">
        <h2 id="ib-conflict-workbench-title">Conflict review</h2>
        <span>
          {attention.length === 0 ? "Nothing to settle" : `${attention.length} to settle`}
        </span>
      </div>
      <p className="ib-reference-help">
        A conflict means one shortcut could trigger two actions at the same moment. Nothing changes
        until you pick an option.
      </p>

      {attention.length > 0 ? (
        <ConflictCards
          bindings={bindings}
          conflicts={attention}
          actions={actions}
          scenarios={scenarios}
          onApplyRepair={onApplyRepair}
        />
      ) : (
        <div className="ib-conflict-empty">
          <strong>No conflicts to settle.</strong>
          <span>Every shortcut triggers one clear action.</span>
        </div>
      )}

      {settled.length > 0 && (
        <details className="ib-conflict-settled">
          <summary>
            {settled.length} shared shortcut
            {settled.length === 1 ? " that already works" : "s that already work"}
          </summary>
          <p className="ib-reference-help">
            These actions use the same keys, but the app can tell which one you mean. You can still
            separate them.
          </p>
          <ConflictCards
            bindings={bindings}
            conflicts={settled}
            actions={actions}
            scenarios={scenarios}
            onApplyRepair={onApplyRepair}
          />
        </details>
      )}
    </section>
  );
}

function ConflictCards({
  bindings,
  conflicts,
  actions,
  scenarios,
  onApplyRepair,
}: Required<ConflictRepairPanelProps>) {
  const bindingById = useMemo(
    () => new Map(bindings.map((binding) => [binding.id, binding])),
    [bindings],
  );
  const plans = useMemo(
    () => conflicts.map((conflict) => planConflictRepairs(bindings, conflict)),
    [bindings, conflicts],
  );
  const scenarioEvidence = useMemo(
    () => assessConflictsInScenarios(bindings, conflicts, scenarios),
    [bindings, conflicts, scenarios],
  );

  return (
    <div className="ib-conflict-cards">
      {plans.map((plan, planIndex) => {
        const left = bindingById.get(plan.conflict.leftBindingId);
        const right = bindingById.get(plan.conflict.rightBindingId);
        return (
          <article
            className={`ib-conflict-card is-${plan.disposition}`}
            key={`${plan.conflict.kind}:${plan.conflict.leftBindingId}:${plan.conflict.rightBindingId}`}
          >
            <header>
              <div>
                <span className="ib-conflict-disposition">
                  {dispositionLabel(plan.disposition)}
                </span>
                <strong>{dispositionTitle(plan.disposition)}</strong>
              </div>
            </header>
            <p>{dispositionExplanation(plan.disposition)}</p>
            {plan.conflict.witnessContexts?.length ? (
              <p className="ib-conflict-witness">
                Overlap when: {plan.conflict.witnessContexts.map(contextLabel).join(" + ")}
              </p>
            ) : null}

            <div className="ib-conflict-pair">
              <BindingSummary binding={left} actions={actions} />
              <span aria-hidden="true">↔</span>
              <BindingSummary binding={right} actions={actions} />
            </div>

            <ScenarioEvidence assessments={scenarioEvidence[planIndex] ?? []} />

            <div className="ib-repair-actions" aria-label="Conflict repair options">
              {plan.repairs.map((repair, index) => {
                if (repair.kind === "keep") {
                  return (
                    <div className="ib-repair-keep" key={`keep:${repair.reason}:${index}`}>
                      <strong>{keepLabel(repair.reason)}</strong>
                      <span>Nothing to change.</span>
                    </div>
                  );
                }
                const label = repairLabel(repair, bindingById, actions);
                return (
                  <button
                    type="button"
                    key={`${repair.kind}:${repair.bindingId}:${index}`}
                    onClick={() => onApplyRepair(repair, label)}
                  >
                    <strong>{label}</strong>
                    <span>{repairDescription(repair, bindingById, actions)}</span>
                  </button>
                );
              })}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ScenarioEvidence({ assessments }: { assessments: readonly ConflictScenarioAssessment[] }) {
  if (assessments.length === 0) {
    return null;
  }
  const observed = assessments.filter(
    (assessment) => assessment.outcome !== "notSimultaneouslyActive",
  );
  if (observed.length === 0) {
    return (
      <div className="ib-scenario-evidence">
        <strong>Where both apply</strong>
        <span>Nowhere: these two are never active at the same time in this app.</span>
      </div>
    );
  }

  return (
    <div className="ib-scenario-evidence">
      <strong>Where both apply</strong>
      <ul>
        {observed.map((assessment) => (
          <li key={assessment.scenarioId}>
            <span>{assessment.scenarioLabel}</span>
            <strong>{scenarioOutcomeLabel(assessment.outcome)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function scenarioOutcomeLabel(outcome: ConflictScenarioAssessment["outcome"]): string {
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

function BindingSummary({
  binding,
  actions,
}: {
  binding: Binding | undefined;
  actions: ReadonlyMap<string, ActionDefinition>;
}) {
  const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
  if (!binding) {
    return (
      <div className="ib-conflict-binding">
        <strong>Missing binding</strong>
      </div>
    );
  }
  return (
    <div className="ib-conflict-binding">
      <strong>{actions.get(binding.action)?.title ?? binding.action}</strong>
      <kbd>{displaySequence(binding.sequence, layoutLabels)}</kbd>
      <span>{whenLabel(binding.when)}</span>
      {(binding.priority ?? 0) !== 0 && <small>Priority {binding.priority}</small>}
    </div>
  );
}

function dispositionLabel(disposition: ConflictDisposition): string {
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

function dispositionTitle(disposition: ConflictDisposition): string {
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

function dispositionExplanation(disposition: ConflictDisposition): string {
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

function keepLabel(
  reason: "existingPrecedence" | "potentialConflict" | "redundantSameAction",
): string {
  return reason === "existingPrecedence" ? "Keep it as it is" : "Keep both";
}

function repairLabel(
  repair: Exclude<ConflictRepair, { kind: "keep" }>,
  bindings: ReadonlyMap<string, Binding>,
  actions: ReadonlyMap<string, ActionDefinition>,
): string {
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

function repairDescription(
  repair: Exclude<ConflictRepair, { kind: "keep" }>,
  bindings: ReadonlyMap<string, Binding>,
  actions: ReadonlyMap<string, ActionDefinition>,
): string {
  switch (repair.kind) {
    case "unbind":
      return "Take this shortcut away from the action.";
    case "prefer":
      return "This action runs when both apply.";
    case "narrowContext":
      return `Keep it, except while ${actionTitle(repair.againstBindingId, bindings, actions)} applies.`;
  }
}

function actionTitle(
  bindingId: string,
  bindings: ReadonlyMap<string, Binding>,
  actions: ReadonlyMap<string, ActionDefinition>,
): string {
  const binding = bindings.get(bindingId);
  return binding ? (actions.get(binding.action)?.title ?? binding.action) : bindingId;
}
