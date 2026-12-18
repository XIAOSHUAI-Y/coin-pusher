import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** 原创 16 小节轻摆爵士：电钢琴、拨弦低音、柔和主旋律和刷鼓。离线合成，游戏线程只解码循环。 */
export const MUSIC={bpm:104,bars:16,beats:4,sampleRate:22050};
const sr=MUSIC.sampleRate,beat=60/MUSIC.bpm,seconds=MUSIC.bars*4*beat;
const channels=[new Float32Array(Math.round(seconds*sr)),new Float32Array(Math.round(seconds*sr))];
let seed=8317;
const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1;};
const frequency=midi=>440*2**((midi-69)/12);
function note(midi,startBeats,lengthBeats,volume,kind='piano',pan=0){
  const hz=frequency(midi),start=Math.round(startBeats*beat*sr),duration=lengthBeats*beat,tail=kind==='bass'?.1:.28;
  const left=Math.sqrt((1-pan)/2),right=Math.sqrt((1+pan)/2);
  for(let j=0;j<(duration+tail)*sr;j++){
    const t=j/sr,phase=2*Math.PI*hz*t,attack=Math.min(1,t/(kind==='lead'?.024:.006));
    const release=t<duration?1:Math.exp(-(t-duration)/.055);
    let v;
    if(kind==='bass')v=(Math.sin(phase)+.25*Math.sin(phase*2)*Math.exp(-t*5)+.10*Math.sin(phase*3)*Math.exp(-t*12))*Math.exp(-t*2.6)*attack*release;
    else if(kind==='lead')v=(Math.sin(phase+.007*Math.sin(t*30))+.17*Math.sin(3*phase)+.045*Math.sin(5*phase))*Math.exp(-t*1.1)*attack*release;
    else v=(Math.sin(phase)*Math.exp(-t*2.5)+.26*Math.sin(phase*2.001)*Math.exp(-t*4)+.10*Math.sin(phase*3.005)*Math.exp(-t*7)+.035*Math.sin(phase*5.008)*Math.exp(-t*12))*attack*release;
    const i=(start+j)%channels[0].length;channels[0][i]+=v*volume*left;channels[1][i]+=v*volume*right;
  }
}
function brush(at,accent=false){
  const start=Math.round(at*beat*sr),duration=accent?.15:.045;let low=0,prev=0;
  for(let j=0;j<duration*sr;j++){
    const n=noise();low=low*.67+n*.33;const hp=low-prev;prev=low;
    const value=hp*Math.exp(-j/sr/(accent?.045:.015))*(accent?.07:.035);
    const i=(start+j)%channels[0].length;channels[0][i]+=value*.6;channels[1][i]+=value*.8;
  }
}
const chords=[[60,64,67,69],[57,61,64,67],[62,65,69,72],[55,59,62,65],[60,64,67,71],[57,61,64,67],[62,65,69,72],[55,59,62,65],[65,69,72,76],[65,68,72,75],[60,64,67,69],[57,61,64,67],[62,65,69,72],[55,59,62,65],[60,64,67,69],[55,59,62,65]];
const bass=[[36,43,45,47],[33,40,43,44],[38,45,48,49],[31,38,41,35],[36,43,47,46],[33,40,43,37],[38,45,48,44],[31,38,41,47],[29,36,40,41],[29,36,39,35],[36,43,45,44],[33,40,43,37],[38,45,48,46],[31,38,41,35],[36,43,45,38],[31,38,41,35]];
// 每个音为 [拍内位置, MIDI, 时值]；尾段留白，长循环避免持续抢占碰撞声频段。
const melody=[[[.66,76,.33],[1,79,.75],[2.66,81,.33],[3,79,.6]],[[.66,76,.5],[1.66,73,.5],[3,71,.5]],[[0,74,.75],[1.66,77,.33],[2,76,.6],[3.66,74,.3]],[[0,71,.6],[1,69,.6],[2,67,.9]],[[.66,76,.3],[1,79,.7],[2.66,83,.3],[3,81,.7]],[[0,79,.7],[1.66,76,.3],[2,73,.8]],[[.66,74,.3],[1,77,.8],[2.66,76,.3],[3,74,.6]],[[0,71,.6],[1,69,.6],[2,67,.8]],[[0,81,.8],[1.66,79,.3],[2,76,.75]],[[.66,80,.3],[1,79,.6],[2.66,75,.3],[3,72,.6]],[[0,76,.7],[1.66,79,.3],[2,81,.75]],[[0,79,.5],[1,76,.6],[2.66,73,.3]],[[0,74,.75],[1.66,77,.3],[2,76,.6],[3,74,.5]],[[.66,71,.3],[1,69,.6],[2.66,67,.3]],[[0,72,1.4],[2,76,.6],[3,74,.6]],[[0,71,.6],[1,67,.6]]];
for(let bar=0;bar<16;bar++){
  for(let b=0;b<4;b++){note(bass[bar][b],bar*4+b,.72,.13,'bass',-.12);brush(bar*4+b,b%2===1);brush(bar*4+b+.66);}
  for(const at of[.66,2,3.66])chords[bar].forEach((pitch,i)=>note(pitch,bar*4+at+i*.012,.35,.038,'piano',-.35));
  for(const[at,pitch,len]of melody[bar])note(pitch,bar*4+at,len,.075,'lead',.25);
}
// 尾音回卷与循环开端交叠；微量早反射增加空间感，保留稳定的听感响度。
for(const data of channels){const copy=data.slice();for(let i=0;i<data.length;i++){data[i]+=copy[(i-Math.round(.083*sr)+data.length)%data.length]*.10;}}
let peak=0;for(const data of channels)for(const v of data)peak=Math.max(peak,Math.abs(v));
const frames=channels[0].length,buffer=Buffer.alloc(44+frames*4);buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(2,22);buffer.writeUInt32LE(sr,24);buffer.writeUInt32LE(sr*4,28);buffer.writeUInt16LE(4,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(frames*4,40);
for(let i=0;i<frames;i++)for(let c=0;c<2;c++)buffer.writeInt16LE(Math.round(channels[c][i]/peak*.70*32767),44+i*4+c*2);
const output=fileURLToPath(new URL('../assets/midnight-railway.wav',import.meta.url));await writeFile(output,buffer);
console.log(JSON.stringify({output,seconds,frames,peak,bytes:buffer.length}));
