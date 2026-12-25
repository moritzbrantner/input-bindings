import type { InputBindingsContextScenario } from "./workbench-model.js";
export type WorkbenchContextValue = {
    /** Scenarios the application supplied; null when it supplied none, so nothing is ruled out. */
    declaredScenarios: readonly InputBindingsContextScenario[] | null;
    layoutLabels: ReadonlyMap<string, string>;
};
/** Null outside the workbench, for example when an application embeds only the editor. */
export declare const WorkbenchContext: import("react").Context<WorkbenchContextValue | null>;
