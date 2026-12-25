import type { ConflictKind } from "@moritzbrantner/input-bindings";

export function conflictLabel(kind: ConflictKind): string {
  const labels: Record<ConflictKind, string> = {
    duplicate: "Duplicate",
    ambiguousExact: "Conflict",
    overrideExact: "Overlap, one has priority",
    chordPrefix: "Shared first key",
    potentialExact: "Possible conflict",
    potentialPrefix: "Possible shared first key",
  };
  return labels[kind];
}
