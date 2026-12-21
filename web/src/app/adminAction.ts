/** Runs one change to the Jetson from Settings: asks for the token if needed, toasts, refreshes. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { ADMIN_KEY, POWER_KEY } from "./devices";
import { errorText, useControl } from "./token";
import { useToast } from "./toast";

export function useAdminAction() {
  const control = useControl();
  const toast = useToast();
  const queryClient = useQueryClient();
  /** The key of the change in progress, so only its control shows as busy. */
  const [busy, setBusy] = useState<string | null>(null);

  const run = useCallback(
    async (key: string, what: string, action: () => Promise<unknown>, done?: string) => {
      setBusy(key);
      try {
        await control(action);
        if (done) toast(done);
        return true;
      } catch (err) {
        toast(`${what}: ${errorText(err)}`);
        return false;
      } finally {
        setBusy(null);
        void queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
        void queryClient.invalidateQueries({ queryKey: POWER_KEY });
      }
    },
    [control, toast, queryClient],
  );

  return { busy, run };
}
