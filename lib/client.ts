/** Small things the pages share in the browser. */

import type { Job } from "./types";

export const UNREACHABLE = "The site could not be reached. Check that it is still running, then try again.";

export const working = (job: Job) => !["ready", "failed", "doubtful"].includes(job.step);

export function stepText(job: Job): string {
  if (job.step === "finding") return "Looking for the datasheet";
  if (job.step === "checking") return "Checking the PDF";
  if (job.step === "doubtful") return "Waiting for you";
  if (job.step === "failed") return "Not added";
  if (job.step === "waiting") return "Waiting for the other PDF to finish";
  if (job.step === "saving") return "Preparing it for questions";
  if (job.step === "ready") return "Ready";
  return job.page ? `Reading page ${job.page} of ${job.pages}` : `Reading ${job.pages} pages`;
}
