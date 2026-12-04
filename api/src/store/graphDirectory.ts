import { randomBytes } from 'node:crypto';
import { ClientAssertionCredential, ManagedIdentityCredential, type TokenCredential } from '@azure/identity';
import { ShareError } from '../domain/errors.js';
import type { GuestDirectory } from '../domain/ports.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const EXCHANGE_SCOPE = 'api://AzureADTokenExchange/.default';

export interface GraphDirectoryConfig {
  /** External ID tenant of the externals. */
  tenantId: string;
  /** Its initial domain, the issuer of e-mail identities, e.g. squershare.onmicrosoft.com. */
  tenantDomain: string;
  /** Multi-tenant app registration "SQUER Share Gastkonten" that trusts the identity id-share. */
  clientId: string;
  /** Client ID of the user-assigned identity id-share. */
  managedIdentityClientId: string;
}

/**
 * Guest accounts through Microsoft Graph in the External ID tenant. Signs in without a secret: the
 * managed identity id-share proves itself to the app registration through a federated credential.
 */
export class GraphDirectory implements GuestDirectory {
  private readonly credential: TokenCredential;

  constructor(private readonly config: GraphDirectoryConfig, credential?: TokenCredential, private readonly fetchImpl: typeof fetch = fetch) {
    if (credential) {
      this.credential = credential;
      return;
    }
    const identity = new ManagedIdentityCredential({ clientId: config.managedIdentityClientId });
    this.credential = new ClientAssertionCredential(config.tenantId, config.clientId, async () => {
      const token = await identity.getToken(EXCHANGE_SCOPE);
      return token.token;
    });
  }

  async ensureGuest(email: string): Promise<'existing' | 'created'> {
    if (await this.exists(email)) return 'existing';
    const created = await this.graph('POST', '/users', {
      accountEnabled: true,
      displayName: email,
      mail: email,
      identities: [{ signInType: 'emailAddress', issuer: this.config.tenantDomain, issuerAssignedId: email }],
      // Externals sign in with a one-time code; this password is never stored or shown.
      passwordProfile: { password: `${randomBytes(24).toString('base64url')}aA1!`, forceChangePasswordNextSignIn: false },
      passwordPolicies: 'DisablePasswordExpiration',
    });
    if (created.ok) return 'created';
    // Another request created the account in the meantime.
    if (created.status === 400 && (await this.exists(email))) return 'existing';
    throw new ShareError('unavailable', `guest account could not be created (${created.status})`);
  }

  private async exists(email: string): Promise<boolean> {
    const value = (text: string) => text.replace(/'/g, "''");
    const filter = `identities/any(c:c/issuerAssignedId eq '${value(email)}' and c/issuer eq '${value(this.config.tenantDomain)}')`;
    const response = await this.graph('GET', `/users?$select=id&$filter=${encodeURIComponent(filter)}`);
    if (!response.ok) throw new ShareError('unavailable', `guest directory unavailable (${response.status})`);
    const body = (await response.json()) as { value?: unknown[] };
    return Array.isArray(body.value) && body.value.length > 0;
  }

  private async graph(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> {
    let token: string | undefined;
    try {
      token = (await this.credential.getToken(GRAPH_SCOPE))?.token;
    } catch {
      token = undefined;
    }
    if (!token) throw new ShareError('unavailable', 'guest directory sign-in failed');
    return this.fetchImpl(`${GRAPH}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
}
