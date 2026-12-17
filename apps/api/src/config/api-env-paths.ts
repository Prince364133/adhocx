import { existsSync } from 'fs';
import { dirname, resolve } from 'path';

export function apiEnvFilePaths(cwd: string = process.cwd()): string[] {
  const start = resolve(cwd);
  let directory = start;

  while (true) {
    if (existsSync(resolve(directory, 'apps/api/package.json'))) {
      const apiDirectory = resolve(directory, 'apps/api');
      return [
        resolve(apiDirectory, '.env.local'),
        resolve(apiDirectory, '.env'),
        resolve(directory, '.env.local'),
        resolve(directory, '.env'),
      ];
    }

    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  return [
    resolve(start, '.env.local'),
    resolve(start, '.env'),
    resolve(start, '../../.env.local'),
    resolve(start, '../../.env'),
  ];
}
