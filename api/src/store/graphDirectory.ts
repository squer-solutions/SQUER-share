import { ClientAssertionCredential, ManagedIdentityCredential, type TokenCredential } from '@azure/identity';
import { ShareError } from '../domain/errors.js';
import type { GuestDirectory } from '../domain/ports.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const EXCHANGE_SCOPE = 'api://AzureADTokenExchange/.default';
/**
 * Issuer of an identity that signs in with a one-time code sent by e-mail. An identity with
 * signInType emailAddress and the tenant domain as issuer is an account with a password instead,
 * which makes the sign-in page ask for a password nobody has.
 */
const OTP_ISSUER = 'mail';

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

interface GraphUser {
  id?: string;
  identities?: { signInType?: string; issuer?: string; issuerAssignedId?: string }[];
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
    // One-time code only: a federated identity of the issuer "mail", and no password at all.
    const created = await this.graph('POST', '/users', {
      accountEnabled: true,
      displayName: email,
      mail: email,
      identities: [{ signInType: 'federated', issuer: OTP_ISSUER, issuerAssignedId: email }],
    });
    if (created.ok) return 'created';
    // Another request created the account in the meantime.
    if (created.status === 400 && (await this.exists(email))) return 'existing';
    throw new ShareError('unavailable', `guest account could not be created (${created.status})`);
  }

  /**
   * Deletes the account of an external person (S-82): every account that signs in with this address,
   * by one-time code or, for an older account, by password. Not found counts as done. Only accounts
   * of externals are touched: the address must be the e-mail identity itself (never a user name of
   * the tenant), and an address in the tenant's own domain, where its administrators live, is refused.
   * Entra keeps a deleted account restorable for 30 days before it is gone for good.
   */
  async removeGuest(email: string): Promise<'removed' | 'absent'> {
    if (email.toLowerCase().endsWith(`@${this.config.tenantDomain.toLowerCase()}`)) {
      throw new ShareError('invalid', 'not an account of an external person');
    }
    const ids = new Set([
      ...(await this.idsWithIdentity(email, OTP_ISSUER, 'federated')),
      ...(await this.idsWithIdentity(email, this.config.tenantDomain, 'emailAddress')),
    ]);
    for (const id of ids) {
      const deleted = await this.graph('DELETE', `/users/${encodeURIComponent(id)}`);
      // 404: another request deleted the account in the meantime.
      if (!deleted.ok && deleted.status !== 404) {
        throw new ShareError('unavailable', `guest account could not be deleted (${deleted.status})`);
      }
    }
    return ids.size > 0 ? 'removed' : 'absent';
  }

  /** True for an account with a one-time code and for an older one with a password (issuer: tenant domain). */
  private async exists(email: string): Promise<boolean> {
    return (await this.hasIdentity(email, OTP_ISSUER)) || (await this.hasIdentity(email, this.config.tenantDomain));
  }

  private async hasIdentity(email: string, issuer: string): Promise<boolean> {
    return (await this.usersWithIdentity(email, issuer, 'id')).length > 0;
  }

  /** Ids of the accounts whose identity of this issuer and sign-in type is exactly the address. */
  private async idsWithIdentity(email: string, issuer: string, signInType: string): Promise<string[]> {
    const wanted = email.toLowerCase();
    return (await this.usersWithIdentity(email, issuer, 'id,identities'))
      .filter((user) => Array.isArray(user.identities) && user.identities.some((identity) => identity.issuer === issuer
        && identity.signInType === signInType && identity.issuerAssignedId?.toLowerCase() === wanted))
      .flatMap((user) => (typeof user.id === 'string' && user.id !== '' ? [user.id] : []));
  }

  private async usersWithIdentity(email: string, issuer: string, select: string): Promise<GraphUser[]> {
    const value = (text: string) => text.replace(/'/g, "''");
    const filter = `identities/any(c:c/issuerAssignedId eq '${value(email)}' and c/issuer eq '${value(issuer)}')`;
    const response = await this.graph('GET', `/users?$select=${select}&$filter=${encodeURIComponent(filter)}`);
    if (!response.ok) throw new ShareError('unavailable', `guest directory unavailable (${response.status})`);
    const body = (await response.json()) as { value?: GraphUser[] };
    return Array.isArray(body.value) ? body.value : [];
  }

  private async graph(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Response> {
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
