/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** App registration (SQUER tenant) with the SPA platform and delegated Mail.Send. */
  readonly VITE_MAIL_CLIENT_ID?: string;
  readonly VITE_INTERNAL_TENANT_ID?: string;
}
