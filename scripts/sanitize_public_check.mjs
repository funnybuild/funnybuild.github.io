// Stops files that must not become public, in the index (staged files) and in every commit that this clone knows.
//   node scripts/sanitize_public_check.mjs
// Exit code: 0 clean, 1 blocked. Run it after git add and again after the commit, before the push: a push cannot be taken back.
// It names the rule and the blob, never the words that it found. Names and text only: a renamed picture in another form is not recognised.
import {execFileSync} from 'node:child_process';
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer:64<<20});

// Written so that this file does not match itself.
const deny = [
  ['restricted imagery', /ngii[\W_]*25|T_NGII[_]|Local[A]erial|ortho[p]hoto|aerial[_ -]?(photo|imagery)|정사[ ]?영상|항공[ ]?사진/i],
  ['paid asset source', /market[p]lace/i],
  ['path of a private computer', /[a-z]:[\\/]+(game_build|ue_projects|users)[\\/]/i],
  ['personal mailbox', /[\w.+-]+@(gmail|naver|daum|hanmail|kakao|outlook|hotmail|icloud|yahoo)\.(com|net|co\.kr)\b/i],
  ['key or token', /gh[pousr]_[\w]{30,}|github_pat_\w{30,}|AKIA[A-Z0-9]{16}|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/],
  ['embedded binary', /data:[^,\n]{1,80};base64,|[A-Za-z0-9+/]{1024}/i]
];
const blocked = /(^|\/)(incoming|saved\w*|backup\w*|temp|\.tmp|captures?|reports?|profiles?|experimental|private|tileset\.json|screenshots?)(\/|$)|\.(bak|tmp|tiff?|log|xml|png|jpe?g|zip|mp4)\./i;
const allowed = /^(LICENSE|\.gitignore|\.gitattributes|.+\.(md|html|json|yml|mjs|css))$/;
const limit = 1 << 20;
const checked = new Set();

function check(ok, reason) {
  if (!ok) throw Error('Public export blocked: '+reason);
}
const reasonOf = text => deny.find(([,re]) => re.test(text))?.[0];

function scan(list) {
  for (const entry of list.split('\0').filter(Boolean)) {
    const [meta,path] = entry.split('\t');
    const [mode,id,stage] = meta.split(' ');
    check(/^100(644|755)$/.test(mode) && stage==='0' && !/[\t\r\n\\]/.test(entry.slice(meta.length+1)), 'invalid index/tree');
    const name = path.normalize('NFKC'), short = id.slice(0,10);
    check(allowed.test(name), 'file type not on the list, blob '+short);
    check(!blocked.test(name) && !reasonOf(name), 'path, blob '+short);
    if (checked.has(id)) continue;
    check(Number(git('cat-file','-s',id))<=limit, 'over 1 MiB, blob '+short);
    const body = git('cat-file','blob',id).normalize('NFKC');
    check(!/[\0\uFFFD]/.test(body) && !body.startsWith('version https://git-lfs.'), 'not plain text, blob '+short);
    const why = reasonOf(body);
    check(!why, why+', blob '+short);
    checked.add(id);
  }
}

try {
  check(git('rev-parse','--is-shallow-repository').trim()==='false','full clone required');
  scan(git('ls-files','--stage','-z'));
  const commits = git('rev-list','--all','HEAD').trim().split('\n');
  for (const rev of commits) {
    check(!reasonOf(git('show','-s','--format=%B',rev)),'commit message '+rev.slice(0,10));
    scan(git('ls-tree','-rz','--full-tree',rev).replace(/100(644|755) blob ([a-f0-9]+)\t/g,'100$1 $2 0\t'));
  }
  // A contributor may sign with any address, so this is only a hint. The address itself is not printed.
  const open = git('log','--all','HEAD','--format=%ae%n%ce').split('\n').filter(a => a && !/noreply/i.test(a)).length;
  if (open) console.log('Note:', open, 'author or committer entries show a real e-mail address. To hide yours, use the noreply address of GitHub.');
  console.log('Public check OK', commits.length,'commits',checked.size,'blobs');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
