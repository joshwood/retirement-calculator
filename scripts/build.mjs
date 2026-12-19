import {mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {Script} from 'node:vm'

// Package the small, named-import-only module graph for a self-contained HTML
// document. Fail closed on unsupported module syntax. No runtime code compiler.
const read=path=>readFile(path,'utf8')
const modules=new Map()
async function include(name){
  if(modules.has(name))return
  let source=await read('src/'+name+'.js')
  for(const m of source.matchAll(/^import \{([^}]+)\} from '\.\/(\w+)\.js'$/gm)){
    await include(m[2])
    source=source.replace(m[0],'const {'+m[1]+'} = modules.'+m[2])
  }
  const names=[...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(m=>m[1])
  source=source.replace(/^export /gm,'')
  modules.set(name,'modules.'+name+' = (()=>{\n'+source+'\nreturn {'+names.join(',')+'}\n})();')
}
await include('main')
const bundle='"use strict";\n(()=>{const modules={};\n'+[...modules.values()].join('\n')+'\n})();'
const template=await read('index.html')
const icon=Buffer.from(await read('public/favicon.svg')).toString('base64')
async function assemble(script){
new Script(script)
if(/<\/script/i.test(script))throw Error('Unexpected script terminator')
const hash=createHash('sha256').update(script).digest('base64')
let html=template
  .replace("script-src 'self'", "script-src 'sha256-"+hash+"'")
  .replace("style-src 'self'","style-src").replace("img-src 'self'","img-src")
  .replace('./favicon.svg','data:image/svg+xml;base64,'+icon)
  .replace(/<script type="module"[^>]+><\/script>/,()=>'<script>'+script+'</script>')
for(const m of html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)){
  const css=await read(m[1])
  html=html.replace(m[0],()=>'<style>'+css+'</style>')
}
return html
}
// Embed the pristine app, never the live DOM. Export works after disconnect.
const offline=await assemble(bundle)
const online=await assemble('const offlineDocument='+JSON.stringify(offline).replaceAll('<','\\u003c')+';\n'+bundle)
await rm('dist',{recursive:true,force:true})
await mkdir('dist',{recursive:true})
await writeFile('dist/index.html',online)

for (const page of [online,offline]) {
  const scripts=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  if(scripts.length!==1)throw Error('Expected one inline application script')
  const hash=createHash('sha256').update(scripts[0][1]).digest('base64')
  if(!page.includes("script-src 'sha256-"+hash+"'")||!page.includes("connect-src 'none'")||!page.includes("form-action 'none'"))throw Error('Content policy check failed')
  if(/<(?:script|link|iframe|img)\b[^>]*(?:src|href)=["'](?!data:)/i.test(page))throw Error('External dependency')
}
