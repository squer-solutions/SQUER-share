import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose';
import { describe, expect, it } from 'vitest';
import { issuerFor, mcpResourceUrl, mcpScopeUri, principalFromClaims, type McpAuthConfig } from '../src/domain/mcpAuth.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { bearerToken, principalFromToken } from '../src/platform/mcpToken.js';
import * as adminService from '../src/services/admin.js';
import { addMember } from '../src/services/members.js';
import { admin, employee, guest, setup } from './helpers.js';

const TENANT = '11111111-1111-1111-1111-111111111111';
const config: McpAuthConfig = { internalTenantId: TENANT, adminAppRole: 'Share.Admin', audience: 'mcp-client', scope: 'Share.Manage' };
const claims = {
  tid: TENANT, scp: 'Share.Manage', roles: ['Share.Admin'], oid: 'oid-1', preferred_username: 'Anna.Muster@squer.io',
};

describe('MCP access token claims', () => {
  it('accepts a delegated token of a SQUER admin', () => {
    expect(principalFromClaims(claims, config)).toEqual({
      id: 'oid-1', provider: 'aad', email: 'anna.muster@squer.io', roles: ['share_admin', 'employee'],
    });
  });

  it('accepts a delegated token of any SQUER account as employee', () => {
    expect(principalFromClaims({ ...claims, roles: [] }, config)?.roles).toEqual(['employee']);
    const { roles: _roles, ...withoutRoles } = claims;
    expect(principalFromClaims(withoutRoles, config)?.roles).toEqual(['employee']);
  });

  it('refuses other tenants, missing scope and app-only tokens', () => {
    expect(principalFromClaims({ ...claims, tid: 'other' }, config)).toBeUndefined();
    expect(principalFromClaims({ ...claims, scp: 'User.Read' }, config)).toBeUndefined();
    const { scp: _scp, ...appOnly } = claims;
    expect(principalFromClaims(appOnly, config)).toBeUndefined();
    expect(principalFromClaims(claims, { ...config, internalTenantId: '' })).toBeUndefined();
  });
});

describe('MCP token verification', () => {
  async function signer() {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    const keys = createLocalJWKSet({ keys: [jwk] });
    const sign = (payload: Record<string, unknown>, issuer = issuerFor(TENANT), audience = 'mcp-client') =>
      new SignJWT(payload).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setAudience(audience)
        .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return { keys, sign };
  }

  it('verifies signature, issuer and audience', async () => {
    const { keys, sign } = await signer();
    expect((await principalFromToken(await sign(claims), config, keys))?.email).toBe('anna.muster@squer.io');
    expect(await principalFromToken(await sign(claims, 'https://evil.example/v2.0'), config, keys)).toBeUndefined();
    expect(await principalFromToken(await sign(claims, issuerFor(TENANT), 'other-app'), config, keys)).toBeUndefined();
    const foreign = await signer();
    expect(await principalFromToken(await foreign.sign(claims), config, keys)).toBeUndefined();
    expect(await principalFromToken('not-a-token', config, keys)).toBeUndefined();
  });

  it('reads only a bearer header', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('Basic abc')).toBeUndefined();
    expect(bearerToken(null)).toBeUndefined();
  });
});

describe('MCP protocol', () => {
  const rpc = (method: string, params?: Record<string, unknown>) => parseRpc({ jsonrpc: '2.0', id: 1, method, params });

  it('initializes, lists tools and ignores notifications', async () => {
    const deps = setup();
    const init = await handleRpc(deps, admin, rpc('initialize', { protocolVersion: '2025-06-18' })!);
    expect(init && 'result' in init && init.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} } });
    const list = await handleRpc(deps, admin, rpc('tools/list')!);
    const names = list && 'result' in list ? (list.result as { tools: { name: string }[] }).tools.map((tool) => tool.name) : [];
    expect(names).toEqual(['list_artifacts', 'list_workspaces', 'get_artifact', 'create_artifact', 'update_artifact', 'upload_version', 'remove_version', 'list_versions', 'restore_version', 'change_grant_expiry', 'revoke_grant', 'delete_artifact', 'restore_artifact', 'list_trash', 'preview_link', 'list_activity', 'create_workspace', 'rename_workspace', 'set_workspace_default_expiry', 'create_folder', 'rename_folder', 'delete_folder', 'move_artifact', 'add_workspace_member', 'change_workspace_member_level', 'remove_workspace_member', 'prepare_invitation', 'invite_external', 'record_invitation_sent', 'request_upload', 'complete_upload', 'cancel_upload']);
    // The text of the Claude skill names every tool, so Claude knows them without the connector's list.
    const skill = readFileSync(new URL('../../skill/squer-share-export/SKILL.md', import.meta.url), 'utf8');
    expect(names.filter((name) => !skill.includes(`\`${name}\``))).toEqual([]);
    expect(await handleRpc(deps, admin, parseRpc({ jsonrpc: '2.0', method: 'notifications/initialized' })!)).toBeUndefined();
    expect(parseRpc([{ jsonrpc: '2.0' }])).toBeUndefined();
  });

  it('creates, uploads, changes and deactivates through tools', async () => {
    const deps = setup();
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await handleRpc(deps, admin, rpc('tools/call', { name, arguments: args })!);
      const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
      return { isError: result?.isError, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? '{}') : result?.content[0]?.text };
    };
    const created = await call('create_artifact', { title: 'Pitch', titleEn: 'Pitch EN' });
    const id = created.data.id as string;
    const uploaded = await call('upload_version', { artifactId: id, variant: 'en-mobile', fileName: 'pitch.en-mobile.html', text: '<h1>Hi</h1>' });
    expect(uploaded.data.variants.map((item: { key: string }) => item.key)).toEqual(['en-mobile']);
    expect(uploaded.data.variants[0].uploadedBy).toBe(admin.email);

    expect((await call('upload_version', { artifactId: id, variant: 'de-desktop', fileName: 'x.exe', text: 'x' })).isError).toBe(true);
    expect((await call('upload_version', { artifactId: id, variant: 'de-desktop', fileName: 'x.html' })).isError).toBe(true);
    expect((await call('get_artifact', { artifactId: 'nope' })).isError).toBe(true);

    expect((await call('preview_link', { artifactId: id, variant: 'en-mobile' })).data).toEqual({ url: `https://portal.test/admin/a/${id}/vorschau/en-mobile` });
    await call('update_artifact', { artifactId: id, deactivated: true });
    expect(await call('list_artifacts', {})).toEqual({ isError: false, data: [] });
    expect((await call('list_artifacts', { includeDeactivated: true })).data).toHaveLength(1);
  });

  it('changes the expiry of a grant and revokes it', async () => {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    const grant = await adminService.grantAccess(deps, admin, artifact.id, { email: 'kunde@example.com', expiresAt: null });
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await handleRpc(deps, admin, rpc('tools/call', { name, arguments: { artifactId: artifact.id, grantId: grant.id, ...args } })!);
      return answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
    };
    const now = deps.clock.now().getTime();
    const thirty = JSON.parse((await call('change_grant_expiry', { days: 30 }))?.content[0]?.text ?? '{}');
    expect(new Date(thirty.expiresAt).getTime() - now).toBe(30 * 24 * 60 * 60 * 1000);
    const until = JSON.parse((await call('change_grant_expiry', { expiresAt: '2027-01-31T23:59:59+01:00' }))?.content[0]?.text ?? '{}');
    expect(until.expiresAt).toBe('2027-01-31T22:59:59.000Z');
    expect(JSON.parse((await call('change_grant_expiry', { unlimited: true }))?.content[0]?.text ?? '{}').expiresAt).toBeNull();
    expect((await call('change_grant_expiry', { days: 7, unlimited: true }))?.isError).toBe(true);
    expect((await call('change_grant_expiry', { expiresAt: '2020-01-01T00:00:00Z' }))?.isError).toBe(true);

    const revoked = JSON.parse((await call('revoke_grant', {}))?.content[0]?.text ?? '{}');
    expect(revoked.revokedBy).toBe(admin.email);
    expect((await call('change_grant_expiry', { days: 7 }))?.isError).toBe(true);
  });

  it('shows the level of members and applies it to the tools', async () => {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    const grant = await adminService.grantAccess(deps, admin, artifact.id, { email: 'kunde@example.com', expiresAt: null });
    await addMember(deps, admin, artifact.id, { email: employee.email, level: 'share' });
    const call = async (principal: typeof admin, name: string, args: Record<string, unknown> = {}) => {
      const answer = await handleRpc(deps, principal, rpc('tools/call', { name, arguments: { artifactId: artifact.id, ...args } })!);
      const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
      return { isError: result?.isError, data: result?.isError ? {} : JSON.parse(result?.content[0]?.text ?? '{}') };
    };
    const shown = await call(employee, 'get_artifact');
    expect(shown.data.artifact.members).toEqual([{ email: employee.email, level: 'share', addedAt: deps.clock.now().toISOString(), addedBy: admin.email }]);
    expect(shown.data.access).toMatchObject({ view: true, share: true, edit: false, delete: false });
    expect((await call(employee, 'change_grant_expiry', { grantId: grant.id, days: 7 })).isError).toBe(false);
    expect((await call(employee, 'update_artifact', { title: 'x' })).isError).toBe(true);
    expect((await call(employee, 'delete_artifact')).isError).toBe(true);

    await addMember(deps, admin, artifact.id, { email: employee.email, level: 'edit' });
    expect((await call(employee, 'update_artifact', { title: 'Neu' })).isError).toBe(false);
    expect((await call(employee, 'revoke_grant', { grantId: grant.id })).isError).toBe(false);
    expect((await call(guest, 'get_artifact')).isError).toBe(true);
  });
});

describe('connector address', () => {
  it('uses the portal host as resource and as prefix of the scope', () => {
    expect(mcpResourceUrl('https://share.example/')).toBe('https://share.example/api/mcp');
    expect(mcpScopeUri('https://share.example', 'Share.Manage')).toBe('https://share.example/api/mcp/Share.Manage');
  });
});
