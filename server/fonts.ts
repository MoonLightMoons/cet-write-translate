import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { SystemFont } from '../shared/fonts.ts';

const run = promisify(execFile);
const options = { encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true } as const;

// WPF supplies localized family names; GDI also includes the legacy family
// names used by some installed fonts and individual font variants.
const windowsScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$rows = @(
  try {
    Add-Type -AssemblyName PresentationCore
    foreach ($family in [System.Windows.Media.Fonts]::SystemFontFamilies) {
      [PSCustomObject]@{ name = $family.Source; aliases = @($family.FamilyNames.Values) }
    }
  } catch {}
  try {
    Add-Type -AssemblyName System.Drawing
    $collection = New-Object System.Drawing.Text.InstalledFontCollection
    try {
      foreach ($family in $collection.Families) {
        [PSCustomObject]@{ name = $family.GetName(1033); aliases = @($family.Name, $family.GetName(2052)) }
      }
    } finally { $collection.Dispose() }
  } catch {}
)
ConvertTo-Json -InputObject $rows -Depth 4 -Compress
`;

function cleanName(value: unknown): string {
  return typeof value === 'string' && !/[\u0000-\u001f\u007f]/.test(value)
    ? value.trim().replace(/^@/, '') : '';
}

export function mergeFontFamilies(rows: SystemFont[]): SystemFont[] {
  const fonts: SystemFont[] = [];
  const byName = new Map<string, SystemFont>();
  for (const row of rows) {
    const name = cleanName(row.name);
    if (!name) continue;
    const aliases = [...new Set([name, ...row.aliases.map(cleanName).filter(Boolean)])];
    const key = name.toLowerCase();
    // Distinct installed families can share a localized alias. Only merge
    // different primary names when each identifies the other as an alias.
    const existing = byName.get(key) ?? aliases.map((alias) => byName.get(alias.toLowerCase()))
      .find((font) => font?.aliases.some((alias) => alias.toLowerCase() === key));
    const font = existing ?? { name, aliases: [] };
    if (!existing) fonts.push(font);
    font.aliases = [...new Set([...font.aliases, ...aliases.filter((alias) => alias.toLowerCase() !== font.name.toLowerCase())])];
    byName.set(key, font);
  }
  return fonts.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

export async function listSystemFonts(): Promise<SystemFont[]> {
  let rows: SystemFont[];
  if (process.platform === 'win32') {
    const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', windowsScript], options);
    rows = JSON.parse(stdout.replace(/^\uFEFF/, '')) as SystemFont[];
  } else if (process.platform === 'darwin') {
    const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
      "ObjC.import('AppKit'); JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))"], options);
    rows = (JSON.parse(stdout) as string[]).map((name) => ({ name, aliases: [] }));
  } else {
    const { stdout } = await run('fc-list', ['--format', '%{family}\\n'], options);
    rows = stdout.split(/\r?\n/).map((line) => {
      const [name, ...aliases] = line.split(',');
      return { name, aliases };
    });
  }
  const fonts = mergeFontFamilies(rows);
  if (!fonts.length) throw new Error('No installed font families were found.');
  return fonts;
}
