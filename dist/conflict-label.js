export function conflictLabel(kind) {
    const labels = {
        duplicate: "Duplicate",
        ambiguousExact: "Conflict",
        overrideExact: "Overlap, one has priority",
        chordPrefix: "Shared first key",
        potentialExact: "Possible conflict",
        potentialPrefix: "Possible shared first key",
    };
    return labels[kind];
}
