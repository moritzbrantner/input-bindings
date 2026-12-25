import { isKeyStroke, type InputStroke, type WhenExpr } from "@moritzbrantner/input-bindings";

import { keyboardLabelForCode } from "./keyboard.ts";
import { formatStroke } from "./model.ts";

/** How a stroke reads on screen: "Ctrl+F" and "W" rather than "Ctrl+f" and "[KeyW]". */
export function displayStroke(
  stroke: InputStroke,
  layoutLabels?: ReadonlyMap<string, string>,
): string {
  if (!isKeyStroke(stroke)) {
    return formatStroke(stroke);
  }
  const { kind, value } = stroke.key;
  const label = kind === "physical" ? keyboardLabelForCode(value, layoutLabels) : upperKey(value);
  return formatStroke({ ...stroke, key: { kind: "logical", value: label } });
}

export function displaySequence(
  sequence: readonly InputStroke[],
  layoutLabels?: ReadonlyMap<string, string>,
): string {
  return sequence.map((stroke) => displayStroke(stroke, layoutLabels)).join(" then ");
}

export function usesKeyPosition(sequence: readonly InputStroke[]): boolean {
  return sequence.some((stroke) => isKeyStroke(stroke) && stroke.key.kind === "physical");
}

/** "editorFocused" becomes "Editor focused". */
export function contextLabel(id: string): string {
  const words = id
    .replace(/[._-]+/gu, " ")
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .toLocaleLowerCase();
  return words.replace(/^./u, (character) => character.toLocaleUpperCase());
}

export function whenLabel(expression: WhenExpr | undefined): string {
  if (!expression || expression.op === "always") {
    return "Everywhere";
  }
  switch (expression.op) {
    case "context":
      return contextLabel(expression.id);
    case "not":
      return `Not (${whenLabel(expression.expr)})`;
    case "all":
      return expression.exprs.map(whenLabel).join(" and ");
    case "any":
      return expression.exprs.map(whenLabel).join(" or ");
  }
}

function upperKey(value: string): string {
  const upper = value.toLocaleUpperCase();
  return value.length === 1 && upper.length === 1 ? upper : value;
}
