import type { ActionDefinition, Binding } from "@moritzbrantner/input-bindings";
import { useCallback, useContext, useId, useMemo, useState } from "react";

import { displaySequence, displayStroke, usesKeyPosition } from "./display.ts";
import { WorkbenchContext } from "./workbench-context.ts";
import {
  buildKeyContextMap,
  filterKeyContextMap,
  keyContextActions,
  type InputBindingsContextScenario,
  type KeyContextBranch,
  type KeyContextNode,
  type KeyContextShadowReason,
} from "./workbench-model.ts";

export type KeyContextMapProps = {
  bindings: readonly Binding[];
  scenarios: readonly InputBindingsContextScenario[];
  actions: ReadonlyMap<string, ActionDefinition>;
};

const SHADOW_LABELS: Record<KeyContextShadowReason, string> = {
  blockedByModal: "blocked by the open menu or dialog",
  lowerContextLayer: "behind the active part of the app",
  lowerRank: "lower priority",
};

/**
 * Inverse view of the bindings: each bound input as a tree root, branching into every declared
 * context scenario and the action the stack resolver selects there. Chord prefixes nest their
 * continuations.
 */
export function KeyContextMap({ bindings, scenarios, actions }: KeyContextMapProps) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [onlyVarying, setOnlyVarying] = useState(false);
  const tree = useMemo(() => buildKeyContextMap(bindings, scenarios), [bindings, scenarios]);
  const titleOf = useCallback((action: string) => actions.get(action)?.title ?? action, [actions]);
  const visible = useMemo(
    () => filterKeyContextMap(tree, { query, onlyVarying, titleOf }),
    [tree, query, onlyVarying, titleOf],
  );
  const filtering = query.trim().length > 0;

  return (
    <section className="ib-keymap" aria-labelledby="ib-keymap-title">
      <div className="ib-section-heading">
        <div>
          <h2 id="ib-keymap-title">Which keys are taken</h2>
          <p>Open a shortcut to see what it does in each part of the app.</p>
        </div>
        <span>
          {visible.length} of {tree.length} shortcut{tree.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="ib-keymap-toolbar">
        <label htmlFor={filterId}>
          Find a key or action
          <input
            id={filterId}
            type="search"
            value={query}
            placeholder="Ctrl+F, Escape, search…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="ib-keymap-toggle">
          <input
            type="checkbox"
            checked={onlyVarying}
            onChange={(event) => setOnlyVarying(event.target.checked)}
          />
          Only shortcuts that change with the part of the app
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="ib-keymap-empty">No shortcut matches.</p>
      ) : (
        <ul className="ib-keymap-tree" aria-label="Shortcuts by context">
          {visible.map((node) => (
            <KeyContextNodeView
              key={`${node.id}:${filtering}`}
              node={node}
              open={filtering}
              titleOf={titleOf}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function KeyContextNodeView({
  node,
  open,
  titleOf,
}: {
  node: KeyContextNode;
  open: boolean;
  titleOf: (action: string) => string;
}) {
  const layoutLabels = useContext(WorkbenchContext)?.layoutLabels;
  const last = node.sequence.at(-1);
  const label =
    node.sequence.length > 1 && last
      ? `then ${displayStroke(last, layoutLabels)}`
      : displaySequence(node.sequence, layoutLabels);
  return (
    <li className="ib-keymap-node">
      <details open={open}>
        <summary>
          <kbd>{label}</kbd>
          <span className="ib-keymap-summary">
            {summarize(node, titleOf)}
            {usesKeyPosition(node.sequence) ? " · matched by key position" : ""}
          </span>
        </summary>
        {node.branches.length > 0 && (
          <ul
            className="ib-keymap-branches"
            aria-label={`${displaySequence(node.sequence, layoutLabels)} by context`}
          >
            {node.branches.map((branch) => (
              <BranchView key={branch.scenarioId} branch={branch} titleOf={titleOf} />
            ))}
          </ul>
        )}
        {node.children.length > 0 && (
          <ul className="ib-keymap-tree ib-keymap-children" aria-label="Next keys">
            {node.children.map((child) => (
              <KeyContextNodeView key={child.id} node={child} open={open} titleOf={titleOf} />
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

function BranchView({
  branch,
  titleOf,
}: {
  branch: KeyContextBranch;
  titleOf: (action: string) => string;
}) {
  const { outcome } = branch;
  return (
    <li className={`ib-keymap-branch is-${outcome.kind}`}>
      <span className="ib-keymap-context">{branch.scenarioLabel}</span>
      <span className="ib-keymap-arrow" aria-hidden="true">
        →
      </span>
      <span className="ib-keymap-outcome">
        {outcome.kind === "action" && <strong>{titleOf(outcome.action)}</strong>}
        {outcome.kind === "ambiguous" && (
          <strong>Conflict: {outcome.actions.map(titleOf).join(", ")}</strong>
        )}
        {outcome.kind === "chord" && (
          <strong>
            Waits for the next key
            {outcome.exactActions.length > 0
              ? `, otherwise ${outcome.exactActions.map(titleOf).join(", ")}`
              : ""}
          </strong>
        )}
        {outcome.kind === "none" && <span>Nothing</span>}
        {branch.shadowed.length > 0 && (
          <small>
            Not here:{" "}
            {branch.shadowed
              .map((entry) => `${titleOf(entry.action)} (${SHADOW_LABELS[entry.reason]})`)
              .join(", ")}
          </small>
        )}
      </span>
    </li>
  );
}

function summarize(node: KeyContextNode, titleOf: (action: string) => string): string {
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
