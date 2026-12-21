/**
 * Whether a local (Ollama) model fits in the Jetson's free memory. The server unloads other
 * local models before loading a new one, so their RAM counts as free.
 */
import type { AiModel, OllamaModel } from "../api/types";

/** Leave at least this much free once the model is loaded, or warn. */
export const HEADROOM_MB = 1024;

export type MemoryLevel = "loaded" | "ok" | "tight" | "no-fit" | "unknown";

export interface MemoryFit {
  level: MemoryLevel;
  needMb: number | null;
  freeMb: number | null;
}

export function memoryFit(
  model: AiModel | undefined,
  availableMb: number | null | undefined,
  loaded: readonly OllamaModel[] = [],
): MemoryFit {
  if (!model) return { level: "unknown", needMb: null, freeMb: null };
  const needMb = model.need_mb ?? null;
  if (loaded.some((m) => m.name === model.id)) return { level: "loaded", needMb, freeMb: null };
  if (availableMb == null || needMb == null) return { level: "unknown", needMb, freeMb: null };
  const freeMb = availableMb + loaded.reduce((sum, m) => sum + m.size_mb, 0);
  const level = needMb > freeMb ? "no-fit" : freeMb - needMb < HEADROOM_MB ? "tight" : "ok";
  return { level, needMb, freeMb };
}

export const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

/** One line for the model picker, or null when there is nothing to say. */
export function memoryNote(fit: MemoryFit): string | null {
  const { level, needMb, freeMb } = fit;
  if (level === "loaded") return null; // the "In memory" line says so
  if (needMb == null || freeMb == null) return null;
  const head = `Needs about ${gb(needMb)} · ${gb(freeMb)} free`;
  if (level === "no-fit") return `${head}. It will not fit: the board may slow down or stop apps.`;
  if (level === "tight") return `${head}. Memory will be tight once it loads.`;
  return `${head}.`;
}
