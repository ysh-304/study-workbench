import { describe, expect, it } from 'vitest';
import {
  buildApkCandidateUrls,
  buildUpdateCheckTasks,
  compareVersions,
  isAllowedGithubExternalUrl,
  parseGithubReleasePayload,
  parseVersionJsonPayload,
  sortReleaseInfos,
} from './updaterSources';

const BLOCKED_HOSTS = [
  'testingcf.jsdelivr.net',
  'fastly.jsdelivr.net',
  'ghfast.top',
  'ghproxy.net',
];

describe('updaterSources', () => {
  it('builds 7 concurrent sources on native and 6 on web with zero blocked mirrors', () => {
    const nativeTasks = buildUpdateCheckTasks(true, 123456);
    const webTasks = buildUpdateCheckTasks(false, 123456);

    expect(nativeTasks).toHaveLength(7);
    expect(webTasks).toHaveLength(6);
    expect(nativeTasks.some((t) => t.url.includes('gh-proxy.com/'))).toBe(true);
    expect(webTasks.some((t) => t.url.includes('gh-proxy.com/'))).toBe(false);

    for (const task of [...nativeTasks, ...webTasks]) {
      for (const blocked of BLOCKED_HOSTS) {
        expect(task.url.includes(blocked)).toBe(false);
      }
    }
  });

  it('compares semantic versions and prioritizes sha256 manifests on ties', () => {
    expect(compareVersions('0.2.0', '0.1.0')).toBe(1);
    expect(compareVersions('v1.0.0', '0.9.0')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);

    const a = parseGithubReleasePayload({
      tag_name: 'v0.2.0',
      published_at: '2026-12-31T00:00:00Z',
      body: 'notes',
      html_url: 'https://github.com/ysh-304/study-workbench/releases/tag/v0.2.0',
    })!;
    const b = parseVersionJsonPayload({
      version: '0.2.0',
      publishedAt: '2026-12-31',
      notes: 'short',
      apkSha256: 'a'.repeat(64),
    })!;
    const sorted = sortReleaseInfos([a, b]);
    expect(sorted[0].apkSha256).toBe('a'.repeat(64));
  });

  it('accepts only valid 64-hex apkSha256 and safe github.com external urls', () => {
    const valid = parseVersionJsonPayload({
      version: '99.0.0',
      apkSha256: 'A'.repeat(64),
      releasePageUrl: 'https://github.com/ysh-304/study-workbench/releases/tag/v99.0.0',
    })!;
    expect(valid.apkSha256).toBe('a'.repeat(64));
    expect(valid.hasUpdate).toBe(true);

    const invalid = parseVersionJsonPayload({
      version: '0.1.0',
      apkSha256: 'not-a-hash',
      releasePageUrl: 'https://evil.example.com/phish',
    })!;
    expect(invalid.apkSha256).toBeUndefined();
    expect(invalid.releasePageUrl).toBe('https://github.com/ysh-304/study-workbench/releases');

    expect(isAllowedGithubExternalUrl('https://github.com/ysh-304/study-workbench/releases')).toBe(true);
    expect(isAllowedGithubExternalUrl('http://github.com/ysh-304/study-workbench')).toBe(false);
    expect(isAllowedGithubExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedGithubExternalUrl('https://github.com.evil.test/x')).toBe(false);
  });

  it('builds prioritized domestic APK download candidate urls', () => {
    const direct = 'https://github.com/ysh-304/study-workbench/releases/download/v0.1.0/StudyWorkbench-v0.1.0.apk';
    const urls = buildApkCandidateUrls(direct);
    expect(urls[0]).toBe(`https://edgeone.gh-proxy.org/${direct}`);
    expect(urls[urls.length - 1]).toBe(direct);
  });
});
