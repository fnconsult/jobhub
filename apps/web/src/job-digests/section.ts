import type { ListedJobDigest } from "./index";

type Profile = { id: string; name: string };

/** One active Profile in Mon compte's « Job Digests » Section, and its Job Digests sent, newest first. */
export interface JobDigestsGroup {
  profile: Profile;
  digests: ListedJobDigest[];
}

/**
 * Mon compte's « Job Digests » Section (ADR-0124, #1235), on the web and in the app: one group per active Profile, in the
 * Profiles' order, even with no Job Digest sent yet, each with the Job Digests sent to it (`digests`, newest first, as
 * the Job Digests module lists them). An Archived Profile is left out, and its Job Digests with it.
 */
export function jobDigestsSection({ profiles, digests }: { profiles: readonly (Profile & { archived?: boolean })[]; digests: readonly ListedJobDigest[] }): JobDigestsGroup[] {
  return profiles
    .filter((profile) => !profile.archived)
    .map(({ id, name }) => ({ profile: { id, name }, digests: digests.filter((digest) => digest.profile.id === id) }));
}
