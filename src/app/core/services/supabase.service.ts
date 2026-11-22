import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

const FALLBACK_SUPABASE_URL = 'https://placeholder.supabase.co';
const FALLBACK_SUPABASE_PUBLISHABLE_KEY = 'placeholder-publishable-key';

/**
 * Singleton wrapper around the official Supabase JS client.
 */
@Injectable({
  providedIn: 'root',
})
export class SupabaseService {
  readonly isConfigured: boolean;
  readonly client: SupabaseClient;

  constructor() {
    const supabaseUrl = environment.supabaseUrl.trim();
    const supabasePublishableKey = environment.supabasePublishableKey.trim();
    this.isConfigured = Boolean(supabaseUrl && supabasePublishableKey);

    this.client = this.isConfigured
      ? createClient(supabaseUrl, supabasePublishableKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        })
      : createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_PUBLISHABLE_KEY, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });
  }
}
