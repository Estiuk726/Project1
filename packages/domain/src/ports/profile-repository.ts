export interface ProfileUpdate {
  displayName?: string;
  homeCountry?: string | null;
  languages?: string[];
  interests?: string[];
  bio?: string | null;
}

export interface Country {
  iso2: string;
  name: string;
}

export interface ProfileRepository {
  update(userId: string, update: ProfileUpdate): Promise<void>;
  countryExists(iso2: string): Promise<boolean>;
  listCountries(): Promise<Country[]>;
}
