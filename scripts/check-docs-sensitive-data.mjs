#!/usr/bin/env node
/**
 * Fail when public docs contain real personal data or credentials.
 *
 * `docs/` is published on GitHub. This check scans the tracked markdown/HTML
 * docs for the classes of data that must never appear there:
 *
 *   - email addresses outside the project's own domains and reserved
 *     example domains (`example.com`, `.example`), unless explicitly allowed
 *   - real device identifiers (Apple UDIDs) and unknown UUIDs
 *   - API keys, webhook secrets, tokens, JWTs, private keys
 *   - a login email paired with a password literal (credential tables)
 *
 * Usage:  node scripts/check-docs-sensitive-data.mjs [--quiet]
 * Exit:   0 clean, 1 findings.
 *
 * When a finding is a false positive, add an explicit, commented allowlist
 * entry below — never loosen a pattern to make a report go quiet.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const QUIET = process.argv.includes('--quiet');

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const DEVICE_ID_RE = /\b0000[89][0-9a-f]{2,4}-[0-9a-f]{8,20}\b/gi;

// Project-owned and reserved domains. `zerotohero.ca` / `chinesezerotohero.com`
// are the company's own addresses (contact, role mailboxes, test accounts).
// `gserviceaccount.com` is a service-account identity, not a secret.
const EMAIL_DOMAIN_ALLOW = [
  /@zerotohero\.ca$/i,
  /@chinesezerotohero\.com$/i,
  /@[a-z0-9.-]*gserviceaccount\.com$/i,
  /@example\.(com|org|net)$/i,
  /@[a-z0-9.-]*\.example$/i,
];

// Exact addresses that are intentionally documented. Add a comment for each:
// an entry here is a decision, not a default.
const EMAIL_EXACT_ALLOW = new Set([
  // The owner's own Google account, which is the Play Console tester identity
  // (SPEC-067/068/074). It is the publisher's contact account, not a customer's.
  'longjiang2005@gmail.com',
  'longjiang2005+googleplaytester@gmail.com',
  // Documentation placeholders that are not valid inboxes.
  'you+lpiap@gmail.com',
  'you@you.com',
  // The DreamHost account on our own textbook-media host. A username, not a
  // credential; it appears in the rsync/ssh commands in ADR-0043 and SPEC-095.
  'dh_5rvnrz@server.chinesezerotohero.com',
]);

// UUIDs that are public identifiers or ephemeral local ids, not user data.
const UUID_ALLOW = new Set([
  // Netlify site ids (ARCH-029, SPEC-108) — not credentials; the API needs a token.
  '796f983a-ac9c-42e4-a066-5605d8b73e5c',
  '5b05fa26-63d1-4105-a9a6-1bab15408fb8',
  // Chrome Web Store publisher id (ARCH-029, SPEC-074) — publicly displayed.
  '650ad6b1-a9d4-43b6-9ff5-a8ae11ada6ad',
  // Ephemeral terminal ids from a debugging session (ARCH-012).
  '53300260-918d-4181-a6c4-f57df7ea3788',
  '5e37c2b0-1b9c-4706-bf9d-d89d5f654adb',
]);

// Exact public Giggy premade catalog voice IDs audited for SPEC-150; these
// are model/voice identifiers (not user IDs, credentials or media URLs).
// Permit these only in that spec; all other UUID checks remain unchanged.
const PUBLIC_GIGGY_SPEC_VOICE_IDS = new Set([
  '00c75e43-b366-4151-a23d-09c9d55788b4',
  '0f07d293-db62-5524-9539-adf9c8fb46df',
  '125d267e-f437-5d24-bd90-9a8e36a16bf7',
  '12e3139e-7db6-5d97-81f8-c78e30062152',
  '149c6efa-47c6-4e91-889e-82fbccdaa44a',
  '17ccfe54-c741-5786-9c18-4f24e83bfaec',
  '1879ce42-9e9e-54ed-97a0-f4779026c5b8',
  '1fb25acb-cde4-5263-9e14-38e47fce8d6f',
  '20587500-b61d-4e1a-9c68-89a1895fa0b1',
  '21f3af37-24e8-554a-a3ae-29bfc31e67a5',
  '2205a4ca-e698-544f-932c-db260a2c9b92',
  '26d434e3-8da3-40a9-a363-5029389c4d35',
  '2dfe46af-c9e4-5a6b-ab04-aec4b96ac50c',
  '2f56da9d-aabb-57ec-bcfd-e9fb7662718c',
  '2f906394-6a99-4ed1-bf20-30a9f49512a3',
  '31d75564-5372-5068-8791-900df4221821',
  '334d0536-8940-5887-b9ac-3c312244b09b',
  '34750973-f043-5274-a048-4119b5b3fcf8',
  '34fb4507-f249-5796-ba8a-eadd2ecfa99e',
  '3590d98f-35d2-5729-8d4e-bc4fbe535462',
  '36687089-5689-4e04-bf2b-20d744ba84fa',
  '3753bcbe-40c5-5afd-8afb-138c5c837c47',
  '3b5bbeeb-633a-534f-b992-059cb7e3a754',
  '3c2a9ae9-84c2-5a8a-88dc-ff11f011584a',
  '3fed2d57-299f-57e4-8dcd-d693a4e1ea69',
  '4000ceae-c878-4b35-bdfc-91c2bd3fa760',
  '41193496-2f16-4c10-a411-ebba5873f1db',
  '4250c80b-9bc5-54db-bb7e-aee47dffeae7',
  '43c9b939-9d98-51cd-92d5-48b35fc651d2',
  '45635d89-aa09-459d-ab0f-d0fabb937da6',
  '460ce435-3b8a-500b-a55e-b4719992eb63',
  '4c4c71c2-fc75-5fc8-a1ae-86733b0ec65f',
  '4d16920b-b5f1-4bdf-960f-a45bd58f568e',
  '50d6a6ce-f7f6-54f6-a7bb-cc0b639740b5',
  '540ca7fe-3a83-56e2-a094-454f6cfcdd6f',
  '544f07e3-ff88-502b-b0d7-85627f4feb7b',
  '547e7c5a-4795-5993-a362-e11a02e1aae0',
  '56772601-0255-5f64-918e-2761236ed78f',
  '58dfa67e-67a2-56d5-8e67-47047cb4007a',
  '5af6c7e9-5e6e-54a0-a9f0-7e7da2a3a348',
  '5f2de822-900c-53d6-a90d-5d62ba2fa8a0',
  '601d1206-03f5-4550-9489-4c5cecd96e2e',
  '606e293f-5185-4357-8873-bf5d13c80115',
  '62353618-5fe5-5f90-9837-8d34a6aa758c',
  '63cd4af6-c1b8-590a-a55a-f232355b5f7a',
  '656f477b-ddb3-4ff5-9d64-1d4b8f2b34dc',
  '6b539586-aada-5dbb-b160-9681faa330b7',
  '6c96b660-18fe-575c-98e4-2f835e6b05a0',
  '6ecb0497-212d-4ed7-86a0-6941e44c28ab',
  '7040fe67-b95b-4b6d-b582-4357e7fd77e9',
  '7043877a-faa2-587b-8073-b341d6de0376',
  '707d40c2-0ceb-5a71-9252-804dad0c3519',
  '7093bf1e-c3a7-5140-b1ba-3b7f5d0605d6',
  '741e8b31-1c6e-52c3-9162-7e7e997768d4',
  '77d74275-0e80-5c79-a16f-3f32862ab354',
  '77e2aa91-157f-42a1-876f-906f12315b54',
  '7967ebdc-bce3-5100-a9d7-092b5a6c573f',
  '7bb8da5b-48ad-4983-b98c-614161b253f8',
  '7cb0c206-cc22-4a3a-bc65-a88a8be681b7',
  '7ebbe042-b5b7-5de8-90fb-8c2b4b717201',
  '7fe5bbb0-3fb8-5c3f-a76f-4a3ebd43f267',
  '81a96b6b-28b3-50c1-9972-aadbfd811003',
  '81e6e05e-fdce-5d23-ba27-bf9a7951abe6',
  '85baccc0-5e6e-5859-9272-afc70956e29a',
  '86ab3b16-6fef-5083-8689-dcdb3441d79e',
  '87fd3d54-ba17-59ed-835f-b7bae259ea68',
  '882837aa-11d7-5002-93bf-83da6e03a696',
  '88547cba-b4e2-472c-b287-084cefc61e15',
  '8a5e46b5-23fb-4398-b7ee-99e2fd5c7e08',
  '8c31374b-42d9-5d99-8298-7560811f879d',
  '8cb31f6b-da27-5ec8-a59e-a3ea43fddc1b',
  '8e396ac0-9775-5597-a43b-adb574aae933',
  '8e7ce54e-4789-43f4-bfe7-823345fc899a',
  '9057cca6-9f50-5fe2-b60a-ccdee4a4029f',
  '980abdd8-fcd2-475b-891c-b27ea2fdad94',
  '98dbbf3c-f361-5d35-87c8-840a47f5cfc8',
  '9a1a25f3-f88d-401d-8ed2-a6a02614cd04',
  '9f0545be-68ae-4e61-a01f-5ad9c0d257c5',
  'a00921a7-793c-5f2f-8172-36cf949910f2',
  'a04ffada-0121-48d1-a912-80b73a6e05c4',
  'a2527aa0-fd01-5189-8f24-4f64a73254f2',
  'a51f6718-2993-56f4-abac-d4fb69b34f5e',
  'a976b52e-3170-5892-a148-2a37dc576215',
  'a99fb2db-1c45-5c26-9a7a-382a74e04559',
  'aa8fc988-1a47-5bd3-ab04-e11e93fcc047',
  'aaab4a36-5cbd-5c89-a4dd-9687f21bc16b',
  'ac5e05a3-944c-54c7-91fc-8c6b47eae303',
  'ae1e98c5-77ff-5778-9540-4d5c8c4ddb97',
  'af684a8e-f709-43be-9643-09cf1ed7a72c',
  'afe71cbe-a1f6-5a61-a62b-f9317ebfce6e',
  'b1b148e9-911a-536b-bcaf-5db32f8ab895',
  'b2150166-ed77-5c4d-b4b9-c9cd294f0e97',
  'b2b15ce1-1617-5f32-a7ff-1fa69f21ec1d',
  'b99fbb2b-6e54-5913-b467-f0aee36a70ef',
  'bb34494a-69be-5057-b28e-18dbb8498945',
  'bc317632-90de-538f-8f62-bf0e1dc7989e',
  'bf0fc0e7-bc32-5601-a7b5-3c20dbf48c63',
  'c05f52ff-d52b-5687-9816-29166faf1d43',
  'c089678d-a17e-551f-9323-4a739e878c8c',
  'c2c0f2be-d0a4-5540-bfa5-c153e018795f',
  'c2f668ec-d0d6-5a43-be46-7b798b8f0342',
  'c334cb6c-8d4f-4580-816b-8bcb9b3fe632',
  'c3516d7e-77ce-5ce7-9581-7e9c88f4fa4d',
  'c4b8cd21-e70d-58fa-abba-9189572496cf',
  'c51b39f4-550b-4645-8ef7-ab0560408408',
  'c6b51a3f-52dd-42a2-882a-ed4ab9f7f894',
  'c7d45c92-9b04-54ce-b4ce-2ccbab69e76f',
  'c8308511-28a2-4ff2-94e7-7b770ee53ed8',
  'c93044b7-cfa3-4dcb-bfd2-693b38059543',
  'cbdc40e0-5076-418f-a812-0cf05d2b2a5e',
  'cc3a7835-bbb1-4408-ada3-2d8676416064',
  'cdf4a974-dd45-505c-9f6c-d5c626f3ce4f',
  'd1c8e43b-308e-4674-b57f-6dc4f53b9a87',
  'd231b56b-54af-42e7-9419-58aa813ac0e5',
  'd38799b3-4280-4f35-8814-f4c1410cebf8',
  'd4452e60-6aec-411b-b449-b84d4b7cceca',
  'db298b56-dd30-55e3-bbfb-44315e8efa7b',
  'dd04a7e5-caf0-5b9c-952a-26666e0a6496',
  'dd73ad44-64ef-5e7a-a270-941010ff233a',
  'dddf628c-beca-4d54-afe8-119cae9c6baf',
  'df4d174f-e555-4074-8426-5da92b09fc6b',
  'e012879c-00b8-5892-a15b-8fc7d64afdf6',
  'e0d7780f-6c02-5c39-8712-806a7fd241f7',
  'e1e064c0-87bb-46bf-89ca-c973fe992145',
  'e475fbd0-d46e-4516-bbe1-6f9c03cdd203',
  'e52b1800-2265-414a-8207-0f8599e9f088',
  'e636db80-d81d-5ac6-ba30-97a49293459d',
  'e9a5d872-a668-4102-bc42-96b74982e9ee',
  'ec76503f-992b-52fd-bd1d-7810b6e67fbe',
  'edd2d6ba-920b-5e12-abeb-54ca02315185',
  'f0508827-1518-49f2-9287-985abc981363',
  'f10da54f-7f91-536e-86cd-1de0600430bf',
  'f2aa4a0c-5826-551e-b52c-1672329d1d2d',
  'f5b68909-d878-5d38-9219-2515cbb4c8f7',
  'fba2ffb2-9430-56fe-9084-d53ba9f2066c',
]);

const SECRET_PATTERNS = [
  [/sk_(?:live|test)_[A-Za-z0-9]{8,}/, 'Stripe secret key'],
  [/whsec_[A-Za-z0-9]{8,}/, 'Stripe webhook secret'],
  [/ghp_[A-Za-z0-9]{20,}/, 'GitHub token'],
  [/github_pat_[A-Za-z0-9_]{20,}/, 'GitHub token'],
  [/AKIA[0-9A-Z]{16}/, 'AWS access key'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'JWT'],
  [/AIza[0-9A-Za-z_-]{30,}/, 'Google API key'],
  [/\bya29\.[0-9A-Za-z_-]{20,}/, 'Google OAuth token'],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, 'SendGrid key'],
];

// A docs table row that pairs a login email with a password after a slash,
// e.g. "| Mary | `user@host` / `s3cretValue` |". Placeholders are excluded below.
const CREDENTIAL_ROW_RE = /^\s*\|.*[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}.*\/\s*[`"'*_]{0,2}[A-Za-z0-9!@#$%^&*_-]{8,}\s*[`"'*_]{0,2}\s*\|/;
const PASSWORD_ASSIGN_RE = /\b(?:password|passwd|pwd|secret|api[_-]?key|client[_-]?secret)\s*[:=]\s*[`"']?([^\s`"',;]{8,})/gi;
// A password written as a bare backticked token in prose, near a credential
// hint ("password", "test credentials", a test-account address). This is the
// shape that let one password survive the first sweep:
//   - Log in with the test credentials (Mary: `tester.mary@…` /
//     `REDACTED_TEST_PASSWORD`)
const BACKTICK_TOKEN_RE = /`([A-Za-z0-9!@#$%^&*_-]{10,40})`/g;
const CREDENTIAL_HINT_RE = /password|passphrase|credential|\blog in\b|tester\.(?:mary|bob)@/i;
// Tokens that are obviously not passwords.
const NOT_A_PASSWORD_RES = [
  /^[0-9a-f]{7,40}$/i, // commit/artifact hash
  /^[A-Z][A-Z0-9_]{2,}$/, // ENV_VAR names (case-sensitive on purpose)
  /^[a-z0-9.-]+\.[a-z]{2,}.*$/i, // domain or path
  /^https?:/i,
];

const PLACEHOLDER_RE = /^(?:<|\$\{|\.\.\.|…|x{3,}|your|change-me|redacted|omitted)/i;
// "password: appleid.apple.com" is prose about where to create an app-specific
// password, not a value. Skip hostnames/URLs.
const HOSTNAME_RE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/.*)?$/i;

const files = execFileSync(
  'git',
  ['ls-files', '-z', 'docs', 'AGENTS.md', 'README.md', 'ROADMAP.md', 'packages/docs/content'],
  { encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean)
  .filter((f) => /\.(md|html)$/i.test(f));

const findings = [];
const add = (file, line, rule, value) => findings.push({ file, line, rule, value });

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = i + 1;
    const prevLine = i > 0 ? lines[i - 1] : '';

    for (const m of raw.matchAll(EMAIL_RE)) {
      const address = m[0];
      if (EMAIL_EXACT_ALLOW.has(address.toLowerCase())) continue;
      if (EMAIL_DOMAIN_ALLOW.some((re) => re.test(address))) continue;
      add(file, line, 'real email address', address);
    }

    for (const m of raw.matchAll(UUID_RE)) {
      if (UUID_ALLOW.has(m[0].toLowerCase())) continue;
      if (file === 'docs/specs/150-continuous-reading-speech.md' && PUBLIC_GIGGY_SPEC_VOICE_IDS.has(m[0].toLowerCase())) continue;
      add(file, line, 'UUID (possible user or device id)', m[0]);
    }

    for (const m of raw.matchAll(DEVICE_ID_RE)) {
      add(file, line, 'Apple device UDID', m[0]);
    }

    for (const [re, name] of SECRET_PATTERNS) {
      const m = raw.match(re);
      if (m) add(file, line, name, m[0]);
    }

    if (CREDENTIAL_ROW_RE.test(raw)) {
      add(file, line, 'email + password in one table row', raw.trim().slice(0, 100));
    }

    for (const m of raw.matchAll(PASSWORD_ASSIGN_RE)) {
      if (PLACEHOLDER_RE.test(m[1]) || HOSTNAME_RE.test(m[1])) continue;
      add(file, line, 'password-like assignment', m[0].slice(0, 100));
    }

    // Password-looking backticked token next to a credential hint.
    const context = `${prevLine}\n${raw}`;
    if (CREDENTIAL_HINT_RE.test(context)) {
      for (const m of raw.matchAll(BACKTICK_TOKEN_RE)) {
        const token = m[1];
        if (NOT_A_PASSWORD_RES.some((re) => re.test(token)) || PLACEHOLDER_RE.test(token)) continue;
        const classes = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((re) => re.test(token)).length;
        // Random-looking: lower + upper + digit, and not a code identifier.
        if (classes < 3 || token.length < 12 || token.includes('*')) continue;
        add(file, line, 'password-like literal', token);
      }
    }
  });
}

const unique = [...new Map(findings.map((f) => [`${f.file}:${f.line}:${f.value}`, f])).values()];
findings.length = 0;
findings.push(...unique);

if (!QUIET) {
  console.log(`Scanned ${files.length} tracked doc files.`);
}

if (findings.length === 0) {
  if (!QUIET) console.log('✅ No sensitive data found.');
  process.exit(0);
}

console.error(`\n❌ ${findings.length} finding(s):\n`);
for (const f of findings) {
  console.error(`  ${f.file}:${f.line}  [${f.rule}]  ${f.value}`);
}
console.error(
  '\nDocs are public. Replace real data with synthetic values ' +
    '(`user@example.com`, `student@university.example`, `<uuid>`), move ' +
    'credential values into a gitignored env file, or add a commented allowlist\n' +
    'entry in scripts/check-docs-sensitive-data.mjs.\n',
);
process.exit(1);
