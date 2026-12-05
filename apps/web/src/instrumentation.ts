/**
 * Runs once when the server starts, before it serves a request (Next.js
 * instrumentation): reads the Provider Secrets, the Platform Settings and the Sign-in Providers a first
 * time and starts listening for their changes, so the first request already uses the keys, settings
 * (the sender of its sign-in email) and sign-in configured in the Back Office rather than env's
 * (ADR-0020, ADR-0033, #209).
 * Then ties the paid Plans still without a Stripe product to the products of their env
 * Prices (#206); billing tries again when it first needs one if Stripe cannot be reached now.
 * And each web site an AI action records in its Provenance queues its logo (ADR-0126, #1269).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startProviderSecrets } = await import("@/provider-secrets/server");
  await startProviderSecrets();
  // The AI routing set on Paramètres (#301): the first AI call is routed by it, not by env's.
  const { startPlatformSettings } = await import("@/platform-settings/server");
  await startPlatformSettings();
  const { startSignInProviders } = await import("@/sign-in-providers/server");
  await startSignInProviders();
  const [{ onProvenanceSite }, { queueEntityLogo }] = await Promise.all([import("@jobhub/ai"), import("@/entity-logos/server")]);
  onProvenanceSite((link) => void queueEntityLogo(link));
  try {
    const { getBilling } = await import("@/billing/server");
    await getBilling().linkPlansToEnvPrices();
  } catch (error) {
    console.error("[billing] could not tie the Plans to their Stripe products at startup; retried on first use", error);
  }
}
