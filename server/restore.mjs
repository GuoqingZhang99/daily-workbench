import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {restoreBackup} from './backup.mjs';

export {restoreBackup};

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (process.argv.length!==4) {
    console.error('用法：node server/restore.mjs <备份目录> <此前不存在的还原目录>');
    process.exitCode=2;
  } else {
    try {
      const result=restoreBackup(process.argv[2],process.argv[3]);
      console.log(JSON.stringify(result,null,2));
    } catch(error){
      console.error('未完成还原。',error.message);
      process.exitCode=1;
    }
  }
}
