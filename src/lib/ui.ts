import { fmtLastSeen, fmtDurationUz } from "./format";

export function agoLabel(at: number | null | undefined): string {
  if (!at) return "yaqinda";
  return `oxirgi marta ${fmtLastSeen(at)}`;
}

export const DENSITY_GAP: Record<string, number> = {
  zich: 3,
  qulay: 10,
  keng: 18,
};

export const DENSITY_PAD: Record<string, string> = {
  zich: "py-2",
  qulay: "py-3",
  keng: "py-5",
};

export function streamDuration(startedAt: number, endedAt?: number | null): string {
  const end = endedAt ?? Date.now();
  return fmtDurationUz(Math.max(0, Math.round((end - startedAt) / 1000)));
}

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}
