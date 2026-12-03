import { PREREG } from "@/lib/forward";

/** Scoring begins with the first board sealed after the freeze: the worker commits it at 00:05 UTC. */
export const SCORING_STARTS = PREREG.scoredFrom + 5 * 60_000;
