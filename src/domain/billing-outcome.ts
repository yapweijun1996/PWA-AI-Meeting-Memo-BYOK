import type { Job } from "./model";

/**
 * The single place that turns what a paid request showed into a job state and billing label.
 * An unknown outcome is never retried automatically: the user must check the provider account.
 */
export type PaidOutcome =
  /** Nothing reached the provider (local block, or the free key check refused first). */
  | "not_submitted"
  /** The provider answered 401, or a free probe proved the key is refused. No charge was made. */
  | "rejected_key"
  /** A complete, validated response arrived. */
  | "completed"
  /** The provider answered with a definite error; whether it charged depends on reported usage. */
  | "failed"
  /** The request may have reached the provider but no trustworthy result came back. */
  | "unknown";

export type PaidOutcomeEvidence = Readonly<{
  /** The request was written to the network. */
  sent: boolean;
  /** A complete response passed validation. */
  successful: boolean;
  /** The provider answered 401, or a probe after a hidden browser failure proved a refused key. */
  keyRejected: boolean;
  /** The provider answered, but with an error or an incomplete body. */
  definiteFailure?: boolean;
}>;

export function classifyPaidOutcome(evidence: PaidOutcomeEvidence): PaidOutcome {
  if (evidence.successful) return "completed";
  if (evidence.keyRejected) return "rejected_key";
  if (!evidence.sent) return "not_submitted";
  return evidence.definiteFailure ? "failed" : "unknown";
}

type JobOutcomeFields = Pick<Job, "state" | "billing">;

/** `costKnown` is true when the provider reported a charge for this request. */
export function jobFieldsForOutcome(outcome: PaidOutcome, costKnown = false): JobOutcomeFields {
  const billing: Job["billing"] = costKnown ? "provider_reported" : "possibly_charged";
  switch (outcome) {
    case "completed": return { state: "completed", billing };
    case "rejected_key":
    case "not_submitted": return { state: "failed", billing: "not_submitted" };
    case "failed": return { state: "failed", billing };
    case "unknown": return { state: "outcome_unknown", billing };
  }
}

/** Only these outcomes may be sent again without the user reviewing a provider account. */
export const retriableWithoutReview = (outcome: PaidOutcome) => outcome === "not_submitted";

/** One refusal message for every paid route; translated in ui-messages.ts by its exact text. */
export const KEY_REJECTED_MESSAGE = "The API key was rejected (invalid, expired or for the wrong project). No charge was made. Update the key in Settings, then try again.";
