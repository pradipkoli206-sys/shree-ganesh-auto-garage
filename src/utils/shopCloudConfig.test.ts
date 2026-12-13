import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirebaseConfigSnippet,
  formatOwnerMobileLine,
  isFirebaseConfigComplete,
  isValidBackupPayloadStructure,
  parseFirebaseConfigInput,
  sanitizeGarageFilenamePrefix,
} from './shopCloudConfig';

test('parseFirebaseConfigInput parses full Firebase Console JS snippet with imports and comments', () => {
  const rawSnippet = `
    // Import the functions you need from the SDKs you need
    import { initializeApp } from "firebase/app";
    import { getAnalytics } from "firebase/analytics";

    // Your web app's Firebase configuration
    const firebaseConfig = {
      apiKey: "AIzaSyDemoKey1234567890",
      authDomain: "my-demo-garage.firebaseapp.com",
      projectId: "my-demo-garage",
      storageBucket: "my-demo-garage.firebasestorage.app",
      messagingSenderId: "123456789012",
      appId: "1:123456789012:web:abcdef123456",
      measurementId: "G-DEMO123456",
    };

    // Initialize Firebase
    const app = initializeApp(firebaseConfig);
  `;

  const parsed = parseFirebaseConfigInput(rawSnippet);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.config, {
    apiKey: 'AIzaSyDemoKey1234567890',
    authDomain: 'my-demo-garage.firebaseapp.com',
    projectId: 'my-demo-garage',
    storageBucket: 'my-demo-garage.firebasestorage.app',
    messagingSenderId: '123456789012',
    appId: '1:123456789012:web:abcdef123456',
    measurementId: 'G-DEMO123456',
  });
});

test('parseFirebaseConfigInput parses plain JSON, single-quoted JS, empty input, and rejects incomplete configs', () => {
  // Plain JSON
  const jsonRes = parseFirebaseConfigInput(
    JSON.stringify({
      apiKey: 'KEY1',
      authDomain: 'demo.firebaseapp.com',
      projectId: 'demo-proj',
      appId: '1:111:web:222',
    })
  );
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.config?.projectId, 'demo-proj');

  // Single-quoted JS
  const singleRes = parseFirebaseConfigInput(`{
    apiKey: 'KEY2',
    authDomain: 'single.firebaseapp.com',
    projectId: 'single-proj',
    appId: '1:222:web:333'
  }`);
  assert.equal(singleRes.ok, true);
  assert.equal(singleRes.config?.apiKey, 'KEY2');

  // Empty input => optional Firebase (not an error)
  const emptyRes = parseFirebaseConfigInput('   ');
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.config, null);

  // Missing required fields => clear error
  const badRes = parseFirebaseConfigInput(`const firebaseConfig = { apiKey: "ONLY_KEY" };`);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.error?.includes('projectId'));
  assert.ok(badRes.error?.includes('appId'));
});

test('formatFirebaseConfigSnippet, sanitizeGarageFilenamePrefix, and isValidBackupPayloadStructure work cleanly', () => {
  const snippet = formatFirebaseConfigSnippet({
    apiKey: 'K1',
    authDomain: 'a.firebaseapp.com',
    projectId: 'proj-a',
    appId: 'app-a',
  });
  assert.ok(snippet.includes('const firebaseConfig ='));
  assert.equal(isFirebaseConfigComplete(parseFirebaseConfigInput(snippet).config), true);

  assert.equal(sanitizeGarageFilenamePrefix('Royal Auto Garage!'), 'Royal_Auto_Garage');
  assert.equal(sanitizeGarageFilenamePrefix('   '), 'Auto_Garage');

  assert.equal(
    isValidBackupPayloadStructure({
      appName: 'Any Garage Name',
      data: { bills: [], products: [], customers: [] },
    }),
    true
  );
  assert.equal(isValidBackupPayloadStructure({ data: {} }), false);
  assert.equal(isValidBackupPayloadStructure(null), false);
});

test('formatOwnerMobileLine formats Prop. Owner | Mob: Mobile when filled and Mob: Mobile when blank', () => {
  assert.equal(
    formatOwnerMobileLine('Rajesh Patil', '9876543210'),
    'Prop. Rajesh Patil | Mob: 9876543210'
  );
  assert.equal(
    formatOwnerMobileLine('  Rajesh Patil  ', ' 9876543210 '),
    'Prop. Rajesh Patil | Mob: 9876543210'
  );
  assert.equal(formatOwnerMobileLine('', '9876543210'), 'Mob: 9876543210');
  assert.equal(formatOwnerMobileLine(undefined, '9876543210'), 'Mob: 9876543210');
  assert.equal(formatOwnerMobileLine('Rajesh Patil', ''), 'Prop. Rajesh Patil');
  assert.equal(formatOwnerMobileLine('', ''), 'Mob: -');
});
