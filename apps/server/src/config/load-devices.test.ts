import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadDevices } from './load-devices';

const validDevice = (id: string) => `
id: ${id}
name: Device ${id}
protocol: virtual
points:
  - id: t1
    name: Temp
    kind: sensor
    source: { generator: constant, value: 1 }
`;

async function tempDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'backnet-config-'));
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(dir, name), content);
  }
  return dir;
}

describe('loadDevices', () => {
  it('loads valid device files', async () => {
    const dir = await tempDir({ 'a.yaml': validDevice('a'), 'b.yml': validDevice('b') });
    const result = await loadDevices(dir);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.devices.map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('reports a missing directory', async () => {
    const result = await loadDevices(path.join(tmpdir(), 'backnet-does-not-exist'));
    expect(result.ok).toBe(false);
  });

  it('reports an empty directory', async () => {
    const dir = await tempDir({});
    const result = await loadDevices(dir);
    expect(result.ok).toBe(false);
  });

  it('reports a YAML syntax error with a line number', async () => {
    const dir = await tempDir({ 'bad.yaml': 'id: a\nname: [unclosed\n' });
    const result = await loadDevices(dir);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0]?.file).toBe('bad.yaml');
      expect(result.issues[0]?.message).toMatch(/line \d+/);
    }
  });

  it('reports a validation error with the field path', async () => {
    const dir = await tempDir({
      'a.yaml': validDevice('a').replace('kind: sensor', 'kind: thermometer'),
    });
    const result = await loadDevices(dir);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.path).toBe('points.0.kind');
  });

  it('reports duplicate device ids across files', async () => {
    const dir = await tempDir({ 'a.yaml': validDevice('same'), 'b.yaml': validDevice('same') });
    const result = await loadDevices(dir);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.message).toContain('already used in a.yaml');
  });

  it('accepts the example configuration shipped with the repository', async () => {
    const result = await loadDevices(
      path.resolve(import.meta.dirname, '../../../../config.example/devices'),
    );
    expect(result).toMatchObject({ ok: true });
  });
});
