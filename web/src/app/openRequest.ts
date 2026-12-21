/**
 * The assistant's suggestion buttons open a page with a request in the router state, for
 * example { open: "free-memory" } or { run: true }. The control that owns it reacts once and
 * clears the request, so a reload or Back does not repeat it.
 */
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export function useOpenRequest(
  match: (state: Record<string, unknown>) => boolean,
  onOpen: (state: Record<string, unknown>) => void,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as Record<string, unknown> | null;
  const hit = !!state && match(state);
  const cb = useRef(onOpen);
  useEffect(() => {
    cb.current = onOpen;
  });
  useEffect(() => {
    if (!hit || !state) return;
    cb.current(state);
    void navigate(".", { replace: true, state: null });
  }, [hit, state, navigate]);
}
