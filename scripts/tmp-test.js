const { spawnSync } = require('child_process');
const files = require('fs').readdirSync('test').filter((f) => f.endsWith('.test.js')).map((f) => `test/${f}`);
const r = spawnSync(process.execPath, ['--test', ...files], { encoding: 'utf8', timeout: 80000 });
console.log(process.version, r.status, (r.stdout + r.stderr).slice(-9000));