import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const workingDirectory = process.cwd();
const workspaceRoot = [
  workingDirectory,
  path.resolve(workingDirectory, 'adhocx'),
  path.resolve(workingDirectory, '..', '..'),
].find((candidate) => existsSync(path.join(candidate, 'apps', 'corporate'))) ?? workingDirectory;

loadEnvConfig(workspaceRoot, process.env.NODE_ENV === 'development', console, true);

export function GET() {
  const apiKey = (
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ||
    process.env.GOOGLE_MAPS_BROWSER_API_KEY ||
    ''
  ).trim();

  return NextResponse.json(
    { apiKey },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
