// A login-directory summary contains account choices, not the organization.
export function resolveLoginDirectorySummaryStatus({ brandId, readyBrandId, previous, bootstrapStillRunning }) {
  if (readyBrandId !== brandId) {
    return previous?.brandId === brandId && previous?.status === "error" ? "error" : "loading";
  }
  return bootstrapStillRunning ? previous.status : "ready";
}
