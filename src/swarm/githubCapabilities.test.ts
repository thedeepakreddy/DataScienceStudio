import { afterEach, describe, expect, it, vi } from 'vitest';

const engineMock = vi.hoisted(() => ({
  notebooks: {
    list: vi.fn(async () => [{ id: 'nb1', name: 'Weekly churn', language: 'python', revision: 3 }]),
    get: vi.fn(async () => ({ id: 'nb1', name: 'Weekly churn', revision: 3, notebook: { nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [] } })),
  },
}));
vi.mock('../engine/client', async orig => ({ ...(await orig<any>()), engine: engineMock }));

import { CAPABILITIES, NOT_FOR_AGENTS } from './catalog';
import { rulePlan } from './plan';
import { preApproved } from './runtime';
import { parseRepo, slug, toGitHubFile } from '../github/client';

const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

/** The studio's /api/github, as the browser sees it. */
function stubApi() {
  const posts: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url, 'http://studio');
    if (u.pathname === '/api/github/contents') return new Response(JSON.stringify({ path: u.searchParams.get('path') ?? '', items: [
      { name: 'data', path: 'data', type: 'dir', size: 0 }, { name: 'q3.csv', path: 'q3.csv', type: 'file', size: 9 }, { name: 'a.ipynb', path: 'a.ipynb', type: 'file', size: 2 }] }));
    if (u.pathname === '/api/github/file') return new Response('region,amount\nnorth,1\nsouth,2\n');
    if (u.pathname === '/api/github/commit') {
      const body = JSON.parse(String(init?.body));
      posts.push(body);
      return new Response(JSON.stringify({ repo: body.repo, branch: body.newBranch ?? 'main', sha: 'c1', commitUrl: 'https://github.com/ana/sales/commit/c1', pullRequestUrl: body.newBranch ? 'https://github.com/ana/sales/pull/2' : null, files: body.files.map((f: any) => f.path) }));
    }
    return new Response(JSON.stringify({ error: 'Connect GitHub first.', code: 'github_not_connected' }), { status: 401 });
  }));
  return posts;
}

describe('agents and GitHub', () => {
  it('the planner sends GitHub requests to the right skill', () => {
    const plan = (r: string) => rulePlan(r, null).tasks.map(t => [t.capability, t.params]);
    expect(plan('Open data/q3_sales.csv from github ana/sales')).toEqual([['github.import', { repo: 'ana/sales', path: 'data/q3_sales.csv' }]]);
    expect(plan('import sales.xlsx from https://github.com/ana/sales.git on dev')).toEqual([['github.import', { repo: 'ana/sales', path: 'sales.xlsx', ref: 'dev' }]]);
    expect(plan('List the files in github ana/sales')).toEqual([['github.files', { repo: 'ana/sales' }]]);
    expect(plan('Save the notebook Weekly churn to github ana/sales as a pull request')).toEqual([['github.save_notebook', { repo: 'ana/sales', notebook: 'Weekly churn', pullRequest: true }]]);
    expect(plan('Push the report to ana/sales with the data')).toEqual([['github.save_report', { repo: 'ana/sales', include: ['report', 'code', 'data'] }]]);
  });

  it('saving to GitHub waits for approval in every mode; reading does not', () => {
    for (const id of ['github.save_notebook', 'github.save_report']) {
      expect(preApproved(id, 'auto'), id).toBe(false);
      expect(preApproved(id, 'ask'), id).toBe(false);
    }
    expect(preApproved('github.files', 'auto')).toBe(true);
    expect(preApproved('github.import', 'auto')).toBe(true);     // like loading a sample: its own approval when asked first
    expect(preApproved('github.import', 'ask')).toBe(false);
    expect(NOT_FOR_AGENTS['github.connect']).toMatch(/only you/);
  });

  it('lists what the studio can open, and opens a data file onto the screen', async () => {
    stubApi();
    const port: any = { openDataset: vi.fn(), getDataset: () => null };
    const files = await CAPABILITIES['github.files'].run({ repo: 'ana/sales' }, port, signal);
    expect(files.summary).toBe('ana/sales: folders data/; data files q3.csv; notebooks a.ipynb.');
    const r = await CAPABILITIES['github.import'].run({ repo: 'ana/sales', path: 'q3.csv' }, port, signal);
    expect(r.summary).toMatch(/^Opened q3.csv from ana\/sales: 2 rows, 2 columns/);
    expect(port.openDataset.mock.calls[0][0].filename).toBe('q3.csv');
    expect(CAPABILITIES['github.import'].validate({ repo: 'ana/sales', path: 'notes.docx' }, null)).toMatch(/CSV/);
    expect(CAPABILITIES['github.files'].validate({ repo: 'not a repo' }, null)).toMatch(/owner\/name/);
  });

  it('saves a stored notebook as .ipynb, on a new branch with a pull request when asked', async () => {
    const posts = stubApi();
    const r = await CAPABILITIES['github.save_notebook'].run({ repo: 'ana/sales', notebook: 'weekly', pullRequest: true }, {} as any, signal);
    expect(posts[0]).toMatchObject({ repo: 'ana/sales', message: 'Save notebook “Weekly churn”', files: [{ path: 'notebooks/weekly-churn.ipynb' }], pullRequest: { title: 'Save notebook “Weekly churn”' } });
    expect(posts[0].newBranch).toMatch(/^studio\/weekly-churn-\d{4}-\d\d-\d\d$/);
    expect(JSON.parse(posts[0].files[0].content).nbformat).toBe(4);
    expect(r.summary).toMatch(/pull request: https:\/\/github.com\/ana\/sales\/pull\/2/);
  });

  it('says so when GitHub isn’t connected', async () => {
    stubApi();
    await expect(CAPABILITIES['github.files'].run({ repo: 'ana/other' }, {} as any, signal)).resolves.toBeTruthy();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Connect GitHub first.', code: 'github_not_connected' }), { status: 401 })));
    await expect(CAPABILITIES['github.files'].run({ repo: 'ana/sales' }, {} as any, signal)).rejects.toThrow('Connect GitHub first.');
  });

  it('helpers: repo names, file names and binary files', () => {
    expect(parseRepo('https://github.com/ana/sales.git')).toBe('ana/sales');
    expect(parseRepo('ana/sales/')).toBe('ana/sales');
    expect(parseRepo('ana/../x')).toBeNull();
    expect(slug('Q3 Sales (final)')).toBe('q3-sales-final');
    expect(toGitHubFile('a.zip', new Uint8Array([0, 255, 1]))).toEqual({ path: 'a.zip', content: 'AP8B', encoding: 'base64' });
    expect(toGitHubFile('a.md', '# x')).toEqual({ path: 'a.md', content: '# x' });
  });
});
