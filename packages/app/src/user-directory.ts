import { createContext } from "react";
import type { DirectorySearch } from "@messenger/bindings/client";

export type SearchDirectory = (query: string, signal: AbortSignal) => Promise<DirectorySearch>;
export const UserDirectoryContext = createContext<SearchDirectory | undefined>(undefined);
