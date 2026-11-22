export interface AppEnvironment {
  readonly production: boolean;
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
}
