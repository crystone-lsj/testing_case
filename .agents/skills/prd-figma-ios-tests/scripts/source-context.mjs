#!/usr/bin/env node
// Read the same local project bindings as 配置测试资料.command, without
// starting the test runner, evaluating app code or contacting a model.
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,join,dirname} from 'node:path';
import {parseArgs} from 'node:util';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../../../..');
const sides=['ios','h5'];
async function main(){
  const text={type:'string'},queries={...text,multiple:true};
  const {values:args}=parseArgs({options:{runner:text,ios:text,h5:text,save:{type:'boolean'},
    keyword:queries,'ios-keyword':queries,'h5-keyword':queries}});
  const root=resolve(args.runner??join(repo,'..'));
  const load=name=>import(pathToFileURL(join(root,'analysis',`${name}.mjs`)).href);
  const [{profilePath,loadProfile,saveProfile,source},{indexProject}]=await Promise.all([load('profile'),load('readers')])
    .catch(()=>{throw Error('找不到测试运行器的 analysis 模块。请用 --runner 指定测试工具目录。');});
  const file=profilePath(join(root,'.ios-smoke-tools'),repo);
  const profile=await loadProfile(file);
  const updates={},projects={};
  if(args.save && sides.every(side=>args[side]===undefined))throw Error('--save 需要提供 --ios 或 --h5');
  const searching=Boolean(args.keyword||args['ios-keyword']||args['h5-keyword']);
  for(const side of sides){
    const temporary=args[side]!==undefined;
    const input=temporary?args[side]:profile.projects[side];
    const result=projects[side]={origin:temporary?'argument':'profile'};
    try{
      if(!input?.trim())throw Error('缺少本地源码目录');
      const project=await source(side,input);
      if(project.kind!==side)throw Error('需要已检出的本地目录，Git 地址不能直接检索');
      const index=await indexProject(project.path,side);
      if(!index.count)throw Error('目录中没有可读取的对应类型源文件');
      if(temporary)updates[side]=project.path;
      Object.assign(result,{root:project.path,revision:index.revision,files:index.count});
      if(!searching)continue;
      const terms=[...new Set([...(args.keyword??[]),...(args[`${side}-keyword`]??[])].map(s=>s.trim()).filter(Boolean))];
      if(!terms.length)throw Error('缺少本端检索词，可用 --keyword 同时检索两端');
      result.evidence=[];
      for(const term of terms){
        const hits=await index.search(term);
        result.evidence.push({term,hits:hits.map(({path,line,text,fingerprint})=>({path,line,text,fingerprint}))});
      }
      result.matched=result.evidence.some(entry=>entry.hits.length>0);
    }catch(error){result.error=error.message;}
  }
  const invalid=sides.some(side=>args[side]!==undefined && projects[side].error);
  if(args.save && !invalid){
    Object.assign(profile.projects,updates);
    await saveProfile(file,profile);
  }
  console.log(JSON.stringify({saved:args.save&&!invalid?Object.keys(updates):[],projects},null,2));
  if(invalid||sides.some(side=>projects[side].error && (!args.save || searching)))process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
