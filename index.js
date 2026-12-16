const http = require('http');
const net = require('net');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080;
const UUID = (process.env.UUID || '').trim();
function uuidBytes(u){const h=u.replace(/-/g,'');const b=Buffer.alloc(16);for(let i=0;i<16;i++)b[i]=parseInt(h.substr(i*2,2),16);return b;}
function subContent(){
  const us=process.env.HOST_US||'', sg=process.env.HOST_SG||'';
  const mk=(host,label)=>`vless://${UUID}@${host}:443?encryption=none&security=tls&sni=${host}&type=ws&host=${host}&path=%2Fws#${encodeURIComponent(label)}`;
  const lines=[];
  if(us)lines.push(mk(us,'美国加利福尼亚机房'));
  if(sg)lines.push(mk(sg,'新加坡机房'));
  return Buffer.from(lines.join('\n')).toString('base64');
}
const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/plain'});res.end('ok');}
  else if(req.url==='/sub'){res.writeHead(200,{'Content-Type':'text/plain'});res.end(subContent());}
  else{res.writeHead(404);res.end('not found');}
});
const wss=new WebSocketServer({server,path:'/ws'});
wss.on('connection',ws=>{
  let tcp=null, headerDone=false, queue=[];
  ws.on('message',data=>{
    const buf=Buffer.isBuffer(data)?data:Buffer.from(data);
    if(headerDone){ if(tcp&&tcp.writable)tcp.write(buf); else queue.push(buf); return; }
    // VLESS header: ver(1) uuid(16) addonLen(1) cmd(1) port(2) addrType(1) addr
    try{
      if(buf.length<24)throw new Error('short');
      if(!buf.subarray(1,17).equals(uuidBytes(UUID)))throw new Error('uuid');
      let off=17; const addon=buf[off++]; off+=addon;
      const cmd=buf[off++]; if(cmd!==1)throw new Error('cmd');
      const port=buf.readUInt16BE(off); off+=2;
      const at=buf[off++]; let host='';
      if(at===1){host=[...buf.subarray(off,off+4)].join('.');off+=4;}
      else if(at===2){const l=buf[off++];host=buf.subarray(off,off+l).toString();off+=l;}
      else if(at===3){const p=[];for(let i=0;i<8;i++){p.push(buf.readUInt16BE(off).toString(16));off+=2;}host=p.join(':');}
      else throw new Error('addr');
      const rest=buf.subarray(off);
      headerDone=true;
      tcp=net.connect(port,host,()=>{
        ws.send(Buffer.from([buf[0],0]));
        if(rest.length)tcp.write(rest);
        queue.forEach(q=>tcp.write(q));queue=[];
      });
      tcp.on('data',d=>{if(ws.readyState===1)ws.send(d);});
      tcp.on('error',()=>{try{ws.close();}catch(e){}});
      tcp.on('close',()=>{try{ws.close();}catch(e){}});
    }catch(e){try{ws.close();}catch(_){}}
  });
  ws.on('close',()=>{if(tcp)tcp.destroy();});
  ws.on('error',()=>{if(tcp)tcp.destroy();});
});
server.listen(PORT,()=>console.log('listening',PORT));
