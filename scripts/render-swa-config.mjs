#!/usr/bin/env node
// Writes web/dist/staticwebapp.config.json from the template. Fails if a value is missing or malformed,
// so that no build with placeholders or a foreign identity provider is ever deployed.
// Usage: node scripts/render-swa-config.mjs <template> <output>
// Environment: INTERNAL_TENANT_ID, EXTERNALID_WELL_KNOWN, CONTENT_ORIGIN.
import { readFileSync, writeFileSync } from 'node:fs';

export function render(template, env) {
  const values = {
    __INTERNAL_TENANT_ID__: env.INTERNAL_TENANT_ID ?? '',
    __EXTERNALID_WELL_KNOWN__: env.EXTERNALID_WELL_KNOWN ?? '',
    __CONTENT_ORIGIN__: env.CONTENT_ORIGIN ?? '',
  };
  if (!/^[0-9a-f-]{36}$/.test(values.__INTERNAL_TENANT_ID__)) throw new Error('INTERNAL_TENANT_ID must be a tenant GUID');
  if (!/^https:\/\/[a-z0-9.-]+\.ciamlogin\.com\/[^\s"]+\/\.well-known\/openid-configuration$/.test(values.__EXTERNALID_WELL_KNOWN__)) {
    throw new Error('EXTERNALID_WELL_KNOWN must be the https well-known URL of the External ID tenant (*.ciamlogin.com)');
  }
  if (!/^https:\/\/[a-z0-9.-]+$/.test(values.__CONTENT_ORIGIN__)) throw new Error('CONTENT_ORIGIN must be an https origin without path');
  let output = template;
  for (const [key, value] of Object.entries(values)) output = output.split(key).join(value);
  if (/__[A-Z_]+__/.test(output)) throw new Error('unreplaced placeholder in staticwebapp.config.json');
  JSON.parse(output);
  return output;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [templatePath, outputPath] = process.argv.slice(2);
  if (!templatePath || !outputPath) {
    console.error('usage: render-swa-config.mjs <template> <output>');
    process.exit(2);
  }
  writeFileSync(outputPath, render(readFileSync(templatePath, 'utf8'), process.env));
  console.log(`wrote ${outputPath}`);
}
