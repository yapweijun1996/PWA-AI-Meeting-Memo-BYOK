import { expect, test } from "vitest";
import { classifyPaidOutcome, jobFieldsForOutcome, retriableWithoutReview } from "../src/domain/billing-outcome";

test("a refused key is never recorded as possibly charged", () => {
  const outcome = classifyPaidOutcome({ sent: true, successful: false, keyRejected: true });
  expect(outcome).toBe("rejected_key");
  expect(jobFieldsForOutcome(outcome)).toEqual({ state: "failed", billing: "not_submitted" });
});

test("a request that was sent without a trustworthy result is unknown and not auto-retriable", () => {
  const outcome = classifyPaidOutcome({ sent: true, successful: false, keyRejected: false });
  expect(outcome).toBe("unknown");
  expect(jobFieldsForOutcome(outcome)).toEqual({ state: "outcome_unknown", billing: "possibly_charged" });
  expect(retriableWithoutReview(outcome)).toBe(false);
});

test("only an unsent request may be retried without review", () => {
  const outcome = classifyPaidOutcome({ sent: false, successful: false, keyRejected: false });
  expect(outcome).toBe("not_submitted");
  expect(retriableWithoutReview(outcome)).toBe(true);
});

test("a validated response is completed and reported cost upgrades the billing label", () => {
  expect(jobFieldsForOutcome(classifyPaidOutcome({ sent: true, successful: true, keyRejected: false }))).toEqual({ state: "completed", billing: "possibly_charged" });
  expect(jobFieldsForOutcome("completed", true).billing).toBe("provider_reported");
  expect(jobFieldsForOutcome(classifyPaidOutcome({ sent: true, successful: false, keyRejected: false, definiteFailure: true }), true)).toEqual({ state: "failed", billing: "provider_reported" });
});
