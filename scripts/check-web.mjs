// 静态检查：对 web/ 下每个页面脚本做语法检查（node --check 一次只接受一个文件）
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const files = readdirSync('web').filter((f) => f.endsWith('.js'));
for (const f of files) execFileSync(process.execPath, ['--check', `web/${f}`], { stdio: 'inherit' });
console.log(`web: ${files.length} 个脚本语法检查通过`);
