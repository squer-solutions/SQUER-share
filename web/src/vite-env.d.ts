/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** App registration (SQUER tenant) with the SPA platform and delegated Mail.Send. */
  readonly VITE_MAIL_CLIENT_ID?: string;
  readonly VITE_INTERNAL_TENANT_ID?: string;
  /** Comma-separated domains whose addresses the sign-in page sends to the SQUER sign-in; default squer.io. */
  readonly VITE_INTERNAL_DOMAINS?: string;
}
