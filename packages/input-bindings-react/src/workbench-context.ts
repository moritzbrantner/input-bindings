import { createContext } from "react";

import type { InputBindingsContextScenario } from "./workbench-model.ts";

export type WorkbenchContextValue = {
  /** Scenarios the application supplied; null when it supplied none, so nothing is ruled out. */
  declaredScenarios: readonly InputBindingsContextScenario[] | null;
  layoutLabels: ReadonlyMap<string, string>;
};

/** Null outside the workbench, for example when an application embeds only the editor. */
export const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);
