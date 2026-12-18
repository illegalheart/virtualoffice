const {spawnSync}=require('node:child_process')
const path=require('node:path')
const choices=process.env.PYTHON?[process.env.PYTHON]:process.platform==='win32'?['py','python','python3']:['python3','python']
for(const cmd of choices){
  const args=cmd==='py'?['-3']:[]
  if(spawnSync(cmd,[...args,'-c','import sys;sys.exit(sys.version_info < (3,9))'],{stdio:'ignore'}).status!==0)continue
  const result=spawnSync(cmd,[...args,'-X','utf8',path.join(__dirname,'../workers/build.py'),'--node'],{stdio:'inherit'})
  process.exit(result.status??1)
}
console.error('Python 3.9+ required for building. Set PYTHON to the interpreter path.')
process.exit(1)
