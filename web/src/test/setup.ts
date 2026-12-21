import "@testing-library/jest-dom/vitest";

// jsdom has no ResizeObserver; the Home stage only needs it to exist.
if (!("ResizeObserver" in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom cannot draw; report no canvas context so the 3D view takes its fallback quietly.
HTMLCanvasElement.prototype.getContext = (() =>
  null) as typeof HTMLCanvasElement.prototype.getContext;
