import { readProcessTable } from "./process-table.ts";
import { createIdentityLeaseClosureVerifier } from "./identity-lease-closure.ts";

export async function freshIdentityClosureVerifier(browserFamily: "chrome" | "edge", signal?: AbortSignal) {
  const table = await readProcessTable({ ownership: true, ...(signal ? { signal } : {}) });
  return createIdentityLeaseClosureVerifier({ browserFamily, processListProvider: () => table });
}
