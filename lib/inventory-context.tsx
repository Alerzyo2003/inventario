"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { InventoryType } from "@/lib/types";

type InventoryContextValue = {
  currentType: InventoryType;
  allowedTypes: InventoryType[];
  hasMultipleTypes: boolean;
};

const InventoryContext = createContext<InventoryContextValue>({
  currentType: "clinico",
  allowedTypes: ["clinico"],
  hasMultipleTypes: false,
});

export function InventoryProvider({
  children,
  currentType,
  allowedTypes,
}: {
  children: ReactNode;
  currentType: InventoryType;
  allowedTypes: InventoryType[];
}) {
  return (
    <InventoryContext.Provider
      value={{
        currentType,
        allowedTypes,
        hasMultipleTypes: allowedTypes.length > 1,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventoryType() {
  return useContext(InventoryContext);
}
