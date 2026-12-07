import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const frontendSrc = path.resolve(import.meta.dirname, '..', 'src');

test('Frontend Email Removal Contract Check', async () => {
  const filesToCheck = [
    'components/cardio/upload-section.tsx',
    'pages/home.tsx',
    'hooks/use-analyze-stream.ts',
    'hooks/use-cardio.ts',
    'lib/translations.ts',
  ];

  const forbiddenTokens = [
    'useSendCardioEmail',
    'emailMutation',
    'email_status',
    'EMAIL_RE',
    'uploadMailPlaceholder',
    'uploadLabel',
    'resendReport',
    'emailPlaceholder',
    'sendingMail',
    'reportSentNotice',
  ];

  for (const relPath of filesToCheck) {
    const content = await fs.readFile(path.join(frontendSrc, relPath), 'utf8');
    for (const token of forbiddenTokens) {
      assert.ok(
        !content.includes(token),
        `${relPath} must not contain removed Email token "${token}"`
      );
    }
  }
});
