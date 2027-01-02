import {execFileSync} from 'node:child_process';
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer:64<<20});
const deny = /ngii[\W_]*25|ortho[p]hoto|aerial[_ -]?(photo|imagery)|정사[ ]?영상|항공[ ]?사진|market[p]lace|[a-z]:[\\/](game_build|ue_projects|users)[\\/]|gh[pousr]_[\w]{30,}|github_pat_\w{30,}|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|data:[^,\n]{1,80};base64,|[A-Za-z0-9+/]{1024}/i;
const blocked = /(^|\/)(incoming|saved|backup\w*|temp|\.tmp|captures?|reports?|profiles?|experimental|private|tileset\.json|screenshots?)(\/|$)|\.(bak|tmp|tiff?|log|xml|png|jpe?g|zip|mp4)\./i;
const checked = new Set();
function check(ok, reason) {
  if (!ok) throw Error('Public export blocked: '+reason);
}
function scan(list) {
  for (const entry of list.split('\0').filter(Boolean)) {
    const [meta,path] = entry.split('\t');
    const [mode,id,stage] = meta.split(' ');
    check(/^100(644|755)$/.test(mode) && stage==='0' && !/[\t\r\n\\]/.test(entry.slice(meta.length+1)), 'invalid index/tree');
    const name = path.normalize('NFKC');
    check(/^(LICENSE|\.gitignore|\.gitattributes|.+\.(md|html|json|yml|mjs|css))$/.test(name)
      && !blocked.test(name) && !deny.test(name), 'path '+id.slice(0,10));
    if (checked.has(id)) continue;
    check(Number(git('cat-file','-s',id))<=1048576,'oversize');
    const body = git('cat-file','blob',id).normalize('NFKC');
    check(!/[\0\uFFFD]/.test(body) && !deny.test(body) && !body.startsWith('version https://git-lfs.'),'content '+id.slice(0,10));
    checked.add(id);
  }
}
check(git('rev-parse','--is-shallow-repository').trim()==='false','full clone required');
scan(git('ls-files','--stage','-z'));
const commits = git('rev-list','--all','HEAD').trim().split('\n');
for (const rev of commits) {
  check(!deny.test(git('show','-s','--format=%B',rev)),'commit message');
  scan(git('ls-tree','-rz','--full-tree',rev).replace(/100(644|755) blob ([a-f0-9]+)\t/g,'100$1 $2 0\t'));
}
console.log('Public check OK', commits.length,'commits',checked.size,'blobs');
