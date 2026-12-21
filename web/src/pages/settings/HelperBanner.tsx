/** One notice for the whole tab when the root helper is missing, instead of one per control. */
import { useAdminStatus } from "../../app/devices";
import { useIsLive } from "../../app/telemetry";

export function HelperBanner() {
  const live = useIsLive();
  const { data } = useAdminStatus();
  if (!live || !data || data.helper) return null;
  return (
    <div className="banner" role="note">
      <b>Changes to the Jetson are switched off.</b> Run <code>sudo deploy/install.sh --admin</code>{" "}
      once on the Jetson to turn them on. You can still see everything here.
    </div>
  );
}
