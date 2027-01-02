import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
const scripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts');
const run = (program, args, cwd) => new Promise(done => execFile(program, args, {cwd, encoding:'utf8'},
  (error, stdout, stderr) => done({status: error ? error.code : 0, words: stdout+stderr})));
const node = (file, args, cwd) => run(process.execPath, [path.join(scripts, file), ...args], cwd);

// The forbidden words are put together here, so that the check does not stop this file.
const join = (...parts) => parts.join('');
const cases = [
  ['a plain text file', 'docs/a.md', 'hello', true],
  ['a picture', 'docs/a.png', 'x', false],
  ['an engine asset', 'Content/a.uasset', 'x', false],
  ['a folder for captures', 'Saved_x/a.md', 'x', false],
  ['a name of restricted imagery', join('docs/ngi', 'i25.md'), 'x', false],
  ['a word about restricted imagery', 'docs/a.md', join('ngi', 'i_25'), false],
  ['a path of a private computer', 'docs/a.json', join('"D:', '\\\\', 'GAME_BUILD', '\\\\x"'), false],
  ['a personal mailbox', 'docs/a.md', join('someone@', 'gmail', '.com'), false],
  ['a token', 'docs/a.md', join('gh', 'p_', 'a'.repeat(36)), false],
  ['a large file', 'docs/a.md', 'word '.repeat(300000), false]
];
// Each case has a repository of its own, so they can run side by side.
async function repo(use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'public-check-'));
  const git = async (...args) => {
    const r = await run('git', ['-c','user.name=t','-c','user.email=t@users.noreply.github.com','-c','core.autocrlf=false', ...args], dir);
    assert.equal(r.status, 0, r.words);
  };
  const put = async (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive:true});
    fs.writeFileSync(path.join(dir, name), text);
    await git('add','-f','--',name);
  };
  try {
    await git('init','-q'); await put('README.md','start'); await git('commit','-q','-m','start');
    await use({put, git, check:() => node('sanitize_public_check.mjs', [], dir)});
  } finally { fs.rmSync(dir, {recursive:true, force:true, maxRetries:5}); }
}
describe('guards', {concurrency:4}, () => {
  for (const [name, file, text, ok] of cases) it('staged: '+name, () => repo(async ({put, check}) => {
    await put(file, text);
    const r = await check();
    assert.equal(r.status, ok ? 0 : 1, r.words);
    assert.match(r.words, ok ? /Public check OK/ : /Public export blocked/);
  }));
  it('a file that a later commit deletes is still found', () => repo(async ({put, git, check}) => {
    await put('docs/a.log','x'); await git('commit','-q','-m','add');
    await git('rm','-q','docs/a.log'); await git('commit','-q','-m','remove');
    const r = await check();
    assert.equal(r.status, 1);
    assert.match(r.words, /Public export blocked/);
  }));
  it('rules of the corridor check', async () => {
    const r = await node('check_seoul_gis.mjs', ['--self-test']);
    assert.equal(r.status, 0, r.words);
  });
});
