import { createContext } from "react";
/** Null outside the workbench, for example when an application embeds only the editor. */
export const WorkbenchContext = createContext(null);
