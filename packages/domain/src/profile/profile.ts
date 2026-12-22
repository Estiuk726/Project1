import { DomainError } from '../accounts/errors';
import type { Analytics } from '../ports/analytics';
import type { Country, ProfileRepository, ProfileUpdate } from '../ports/profile-repository';
import type { AccountView } from '../ports/user-repository';
import { LANGUAGES } from './languages';

export interface ProfileDeps {
  profiles: ProfileRepository;
  analytics: Analytics;
}

export const MAX_LANGUAGES = 8;

/** PRD 7.1 screen 2: the minimum profile is home country and at least one language. */
export function hasMinimumProfile(profile: AccountView['profile']): boolean {
  return profile.homeCountry !== null && profile.languages.length > 0;
}

/**
 * PRD 9.2. Updates the caller's own profile. Interests wait for the fixed list (C-03) and the
 * photo for storage (S-04); both are left unchanged here.
 */
export async function updateProfile(
  deps: ProfileDeps,
  account: AccountView,
  update: ProfileUpdate,
): Promise<void> {
  const clean: ProfileUpdate = {};
  if (update.displayName !== undefined) {
    const name = update.displayName.trim();
    if (name.length < 1 || name.length > 50) {
      throw new DomainError('RULE_VIOLATION', 'Your first name must be 1 to 50 characters.');
    }
    clean.displayName = name;
  }
  if (update.homeCountry !== undefined) {
    if (update.homeCountry !== null && !(await deps.profiles.countryExists(update.homeCountry))) {
      throw new DomainError('RULE_VIOLATION', 'Choose a country from the list.');
    }
    clean.homeCountry = update.homeCountry;
  }
  if (update.languages !== undefined) {
    const languages = [...new Set(update.languages)];
    if (languages.length < 1 || languages.length > MAX_LANGUAGES) {
      throw new DomainError('RULE_VIOLATION', `Choose 1 to ${String(MAX_LANGUAGES)} languages.`);
    }
    if (languages.some((code) => !(code in LANGUAGES))) {
      throw new DomainError('RULE_VIOLATION', 'Choose languages from the list.');
    }
    clean.languages = languages;
  }
  if (update.bio !== undefined) {
    const bio = update.bio?.trim() ?? '';
    if (bio.length > 300) throw new DomainError('RULE_VIOLATION', 'Bio is at most 300 characters.');
    clean.bio = bio === '' ? null : bio;
  }

  await deps.profiles.update(account.id, clean);

  const after = { ...account.profile, ...clean };
  if (!hasMinimumProfile(account.profile) && hasMinimumProfile(after)) {
    await deps.analytics.track({ name: 'profile_completed', userId: account.id });
  }
}

export function listCountries(deps: Pick<ProfileDeps, 'profiles'>): Promise<Country[]> {
  return deps.profiles.listCountries();
}
