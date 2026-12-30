import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { deviceConfig, type DeviceConfig } from '@backnet/shared';
import { parse, YAMLParseError } from 'yaml';

export interface ConfigIssue {
  file: string;
  path: string;
  message: string;
}

export type LoadDevicesResult =
  { ok: true; devices: DeviceConfig[] } | { ok: false; issues: ConfigIssue[] };

const describeYamlError = (error: unknown): string => {
  if (error instanceof YAMLParseError) {
    const line = error.linePos?.[0].line;
    return line === undefined ? error.message : `line ${String(line)}: ${error.message}`;
  }
  return error instanceof Error ? error.message : 'unknown YAML error';
};

export async function loadDevices(dir: string): Promise<LoadDevicesResult> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return { ok: false, issues: [{ file: dir, path: '', message: 'directory not found' }] };
  }

  const files = entries.filter((name) => /\.ya?ml$/i.test(name)).sort();
  if (files.length === 0) {
    return {
      ok: false,
      issues: [{ file: dir, path: '', message: 'no .yaml device files found' }],
    };
  }

  const issues: ConfigIssue[] = [];
  const loaded: { file: string; device: DeviceConfig }[] = [];

  for (const file of files) {
    const text = await readFile(path.join(dir, file), 'utf8');

    let raw: unknown;
    try {
      raw = parse(text);
    } catch (error) {
      issues.push({ file, path: '', message: describeYamlError(error) });
      continue;
    }

    const result = deviceConfig.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push({ file, path: issue.path.map(String).join('.'), message: issue.message });
      }
      continue;
    }
    loaded.push({ file, device: result.data });
  }

  const seen = new Map<string, string>();
  for (const { file, device } of loaded) {
    const firstFile = seen.get(device.id);
    if (firstFile === undefined) {
      seen.set(device.id, file);
    } else {
      issues.push({
        file,
        path: 'id',
        message: `device id "${device.id}" is already used in ${firstFile}`,
      });
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, devices: loaded.map(({ device }) => device) };
}
