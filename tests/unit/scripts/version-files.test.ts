// @vitest-environment node
import { updateLockfile, updatePackageJson, updateReadme } from '../../../scripts/lib/version-files.ts';

describe('updateReadme', () => {
  it('replaces every tag reference with the new version', () => {
    const text = [
      'https://cdn.jsdelivr.net/gh/o/r@v0.2.0/dist/bootstrap.js?otg.tools=console',
      'git clone --depth 1 --branch v0.2.0 https://github.com/o/r.git',
      'Download r-0.2.0.zip from archive/refs/tags/v0.1.9.zip.',
      '(v10.20.30)'
    ].join('\n');
    expect(updateReadme(text, '1.0.0')).toBe([
      'https://cdn.jsdelivr.net/gh/o/r@v1.0.0/dist/bootstrap.js?otg.tools=console',
      'git clone --depth 1 --branch v1.0.0 https://github.com/o/r.git',
      'Download r-0.2.0.zip from archive/refs/tags/v1.0.0.zip.',
      '(v1.0.0)'
    ].join('\n'));
  });

  it('leaves look-alikes alone', () => {
    const text = 'dev0.1.0, v1.2, v1.2.3.4, v1.2.3-beta, node v22.18.0x, 1.2.3';
    expect(updateReadme(text, '9.9.9')).toBe(text);
  });
});

describe('updatePackageJson', () => {
  it('sets the version and keeps the format', () => {
    const text = '{\n  "name": "x",\n  "version": "0.0.0-development",\n  "private": true\n}\n';
    expect(updatePackageJson(text, '0.3.0')).toBe('{\n  "name": "x",\n  "version": "0.3.0",\n  "private": true\n}\n');
  });
});

describe('updateLockfile', () => {
  it('sets the top-level and root package versions only', () => {
    const lock = { name: 'x', version: '0.0.0', lockfileVersion: 3, packages: { '': { name: 'x', version: '0.0.0' }, 'node_modules/a': { version: '1.0.0' } } };
    const updated = JSON.parse(updateLockfile(JSON.stringify(lock), '0.3.0'));
    expect(updated.version).toBe('0.3.0');
    expect(updated.packages[''].version).toBe('0.3.0');
    expect(updated.packages['node_modules/a'].version).toBe('1.0.0');
    expect(updateLockfile(JSON.stringify(lock), '0.3.0').endsWith('}\n')).toBe(true);
  });

  it('handles a lockfile without a packages map', () => {
    expect(JSON.parse(updateLockfile('{"version":"0.0.0"}', '1.0.0'))).toEqual({ version: '1.0.0' });
  });
});
