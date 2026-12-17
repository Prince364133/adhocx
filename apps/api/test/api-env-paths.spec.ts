import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { apiEnvFilePaths } from '../src/config/api-env-paths';

describe('API environment file paths', () => {
  it('uses the same API-first env precedence from the workspace or API directory', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'adhocx-api-env-'));
    const apiDirectory = join(workspace, 'apps', 'api');
    mkdirSync(apiDirectory, { recursive: true });
    writeFileSync(join(apiDirectory, 'package.json'), '{}');

    try {
      const expected = [
        resolve(apiDirectory, '.env.local'),
        resolve(apiDirectory, '.env'),
        resolve(workspace, '.env.local'),
        resolve(workspace, '.env'),
      ];

      expect(apiEnvFilePaths(workspace)).toEqual(expected);
      expect(apiEnvFilePaths(apiDirectory)).toEqual(expected);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
