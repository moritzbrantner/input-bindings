import assert from "node:assert/strict";
import { test } from "node:test";

import type { Binding, Conflict } from "@moritzbrantner/input-bindings";

import {
  assessConflictInScenarios,
  assessConflictsInScenarios,
  bindingsForScenario,
  deriveContextScenarios,
  scenarioContextFacts,
  triageConflicts,
} from "../src/workbench-model.ts";

const bindings: Binding[] = [
  {
    id: "global.palette",
    action: "global.palette",
    sequence: [{ key: { kind: "logical", value: "p" }, modifiers: { ctrl: true } }],
  },
  {
    id: "editor.save",
    action: "editor.save",
    sequence: [{ key: { kind: "logical", value: "s" }, modifiers: { ctrl: true } }],
    when: { op: "context", id: "editorFocused" },
  },
  {
    id: "game.jump",
    action: "game.jump",
    sequence: [{ key: { kind: "physical", value: "Space" } }],
    when: { op: "context", id: "gameplay" },
  },
  {
    id: "game.pause",
    action: "game.pause",
    sequence: [{ key: { kind: "logical", value: "Escape" } }],
    when: { op: "context", id: "gameplay" },
  },
  {
    id: "menu.close",
    action: "menu.close",
    sequence: [{ key: { kind: "logical", value: "Escape" } }],
    when: { op: "context", id: "menuOpen" },
  },
];

test("derived scenarios provide a usable global view plus every declared context", () => {
  const scenarios = deriveContextScenarios(bindings);
  assert.deepEqual(
    scenarios.map((scenario) => scenario.id),
    ["global", "context:editorFocused", "context:gameplay", "context:menuOpen"],
  );
  assert.deepEqual(scenarios[1].stack, [{ id: "editorFocused" }]);
});

test("scenario facts merge explicit facts with ordered stack layers", () => {
  assert.deepEqual(
    [
      ...scenarioContextFacts({
        id: "dialog",
        label: "Dialog",
        activeContexts: ["selectionExists"],
        stack: [{ id: "editorFocused" }, { id: "dialogOpen", blocksLower: true }],
      }),
    ].sort(),
    ["dialogOpen", "editorFocused", "selectionExists"],
  );
});

test("shortcut reference only shows bindings whose contexts are reachable", () => {
  const editorScenario = {
    id: "editor",
    label: "Editor",
    activeContexts: ["editorFocused"],
    stack: [{ id: "editorFocused" }],
  } as const;

  assert.deepEqual(
    bindingsForScenario(bindings, editorScenario).map((binding) => binding.id),
    ["global.palette", "editor.save"],
  );
});

test("modal scenarios hide lower and fallback bindings just like runtime resolution", () => {
  const modalScenario = {
    id: "pause-menu",
    label: "Pause menu",
    activeContexts: ["gameplay", "menuOpen"],
    stack: [{ id: "gameplay" }, { id: "menuOpen", blocksLower: true }],
  } as const;

  assert.deepEqual(
    bindingsForScenario(bindings, modalScenario).map((binding) => binding.id),
    ["menu.close"],
  );
});

test("conflict review distinguishes declared stack precedence from a genuinely ambiguous state", () => {
  const conflict: Conflict = {
    leftBindingId: "game.pause",
    rightBindingId: "menu.close",
    kind: "ambiguousExact",
    witnessContexts: ["gameplay", "menuOpen"],
  };
  const assessments = assessConflictInScenarios(bindings, conflict, [
    {
      id: "pause-menu",
      label: "Pause menu",
      activeContexts: ["gameplay", "menuOpen"],
      stack: [{ id: "gameplay" }, { id: "menuOpen", blocksLower: true }],
    },
    {
      id: "flat-overlap",
      label: "Flat overlap",
      activeContexts: ["gameplay", "menuOpen"],
      stack: [],
    },
  ]);

  assert.deepEqual(assessments, [
    { scenarioId: "pause-menu", scenarioLabel: "Pause menu", outcome: "orderedByStack" },
    { scenarioId: "flat-overlap", scenarioLabel: "Flat overlap", outcome: "ambiguous" },
  ]);
});

test("only overlaps the declared scenarios leave open need a decision", () => {
  const conflict: Conflict = {
    leftBindingId: "game.pause",
    rightBindingId: "menu.close",
    kind: "ambiguousExact",
    witnessContexts: ["gameplay", "menuOpen"],
  };
  const contexts = { activeContexts: ["gameplay", "menuOpen"] };
  const menuInFront = {
    id: "menu",
    label: "Menu",
    ...contexts,
    stack: [{ id: "gameplay" }, { id: "menuOpen", blocksLower: true }],
  };
  const flat = { id: "flat", label: "Flat", ...contexts, stack: [] };
  const gameOnly = { id: "game", label: "Game", activeContexts: ["gameplay"], stack: [] };
  const attention = (scenarios: Parameters<typeof triageConflicts>[2]) =>
    triageConflicts(bindings, [conflict], scenarios).attention.length;

  assert.equal(attention([menuInFront]), 0);
  assert.equal(attention([menuInFront, flat]), 1);
  // Without scenarios, or when they leave a context out, nothing rules the conflict out.
  assert.equal(attention(null), 1);
  assert.equal(attention([gameOnly]), 1);
  assert.equal(
    triageConflicts(bindings, [{ ...conflict, kind: "overrideExact" }], null).settled.length,
    1,
  );
});

test("bulk conflict review preserves per-conflict scenario semantics for shared input sequences", () => {
  const denseBindings: Binding[] = [
    ...bindings,
    {
      id: "editor.escape",
      action: "editor.escape",
      sequence: [{ key: { kind: "logical", value: "Escape" } }],
      when: { op: "context", id: "editorFocused" },
    },
  ];
  const conflicts: Conflict[] = [
    {
      leftBindingId: "game.pause",
      rightBindingId: "menu.close",
      kind: "ambiguousExact",
      witnessContexts: ["gameplay", "menuOpen"],
    },
    {
      leftBindingId: "game.pause",
      rightBindingId: "editor.escape",
      kind: "ambiguousExact",
      witnessContexts: ["editorFocused", "gameplay"],
    },
  ];
  const scenarios = [
    {
      id: "pause-menu",
      label: "Pause menu",
      activeContexts: ["gameplay", "menuOpen"],
      stack: [{ id: "gameplay" }, { id: "menuOpen", blocksLower: true }],
    },
    {
      id: "flat-overlap",
      label: "Flat overlap",
      activeContexts: ["editorFocused", "gameplay", "menuOpen"],
      stack: [],
    },
  ] as const;

  assert.deepEqual(
    assessConflictsInScenarios(denseBindings, conflicts, scenarios),
    conflicts.map((conflict) => assessConflictInScenarios(denseBindings, conflict, scenarios)),
  );
});
