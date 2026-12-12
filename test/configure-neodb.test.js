import test from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets } from '../scripts/configure-neodb.js';

test('credential masking removes the secret even when it contains the client id', () => {
  const clientId = 'cid-1234567890';
  const clientSecret = clientId + '-secret-value';
  const leaked = `upload failed ${JSON.stringify({ NEODB_CLIENT_ID: clientId, NEODB_CLIENT_SECRET: clientSecret })}`;
  const masked = redactSecrets(leaked, [clientId, clientSecret]);
  assert.equal(masked.includes(clientId), false);
  assert.equal(masked.includes(clientSecret), false);
  assert.equal(masked.includes('[redacted]'), true);
  assert.equal(redactSecrets('still visible', ['', null]), 'still visible');
});
