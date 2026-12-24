const fs=require('node:fs'),path=require('node:path');
const id=process.argv[2],names={reality:'Zephyr Reality',foundry:'Zephyr Foundry',dimension:'Zephyr Dimension'};
if(!Object.hasOwn(names,id))throw Error('Usage: node desktop/prepare.cjs reality|foundry|dimension');
const root=path.resolve(__dirname,'..'),out=path.join(__dirname,'work',id);fs.mkdirSync(out,{recursive:true});
const assets=['index.html','app.js','core.js','style.css','LICENSE',...(id==='reality'?['spatial.html','spatial.js','spatial-renderer.js','spatial-core.js','integrators.js','rotation.js','contacts.js','expressions.js']:id==='foundry'?['assembly.js','assembly-renderer.js','enclosure-mesh.js','layout.js','csg.js','board-rules.js','fabrication.js','slicer.js']:id==='dimension'?['renderer.js','gltf.js','curves.js','story.js','export.js']:[])];
for(const name of assets)fs.copyFileSync(path.join(root,id,name),path.join(out,name));
fs.copyFileSync(path.join(__dirname,'main.cjs'),path.join(out,'main.cjs'));
const pkg={name:'zephyr-'+id,version:'0.6.0',description:names[id]+' experimental desktop preview',author:'Zephyr Labs',license:'MIT',private:true,main:'main.cjs',scripts:{start:'electron .',dist:'electron-builder --win portable --x64 --publish never'},devDependencies:{electron:'45.8.2','electron-builder':'26.18.0'},build:{appId:'net.zephyrlabs.'+id,productName:names[id],files:['main.cjs',...assets],directories:{output:'dist'},win:{target:['portable'],signAndEditExecutable:false},artifactName:'Zephyr-'+id+'-${version}-${arch}.${ext}',npmRebuild:false}};
fs.writeFileSync(path.join(out,'package.json'),JSON.stringify(pkg,null,2));
const lockSrc=path.join(__dirname,'package-lock.json');
if(fs.existsSync(lockSrc)){const lock=JSON.parse(fs.readFileSync(lockSrc,'utf8'));lock.name=pkg.name;lock.version=pkg.version;if(lock.packages&&lock.packages['']){lock.packages[''].name=pkg.name;lock.packages[''].version=pkg.version;}fs.writeFileSync(path.join(out,'package-lock.json'),JSON.stringify(lock,null,2));}
console.log(out);
