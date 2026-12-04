import { AzureSpeechError } from './config/azureSpeech.ts';
import type { Lang } from '../src/types.ts';
import { normalizeWave } from './speechAudio.ts';
/** Direct Google key only. Khabeer keys must never be sent to Google. */
export async function geminiSpeech(text: string, lang: Lang, signal?: AbortSignal) {
  const key = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
  if (!key) throw new AzureSpeechError('GEMINI_SPEECH_NOT_CONFIGURED',503);
  if (!['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts'].includes(model)) throw new AzureSpeechError('GEMINI_SPEECH_INVALID_MODEL',503);
  const bounded=signal ? AbortSignal.any([signal,AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000);
  try {
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
      method:'POST',redirect:'error',signal:bounded,
      headers:{'x-goog-api-key':key,'content-type':'application/json'},
      body:JSON.stringify({model,input:[{type:'user_input',content:[{type:'text',text,annotations:[{type:'speech_metadata',style:lang==='ar'?'Natural warm Egyptian Arabic, conversational Egyptian dialect; read the text exactly.':'Natural warm English; read the text exactly.'}]}]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice:'Charon'}]}}),
    });
    if(!response.ok){await response.body?.cancel();throw new AzureSpeechError('GEMINI_SPEECH_PROVIDER_FAILED',response.status===429?429:response.status===401||response.status===403?503:502);}
    if(!response.body)throw new AzureSpeechError('GEMINI_SPEECH_INVALID_AUDIO',502);
    const reader=response.body.getReader();const parts:Uint8Array[]=[];let length=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>8*1024*1024){await reader.cancel();throw new AzureSpeechError('GEMINI_SPEECH_INVALID_AUDIO',502);}parts.push(value);}}finally{reader.releaseLock();}
    const data=JSON.parse(Buffer.concat(parts).toString('utf8'));
    const audio=data.steps?.filter((step:any)=>step.type==='model_output').flatMap((step:any)=>step.content||[]).filter((part:any)=>part.type==='audio').at(-1);
    if(typeof audio?.data!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(audio.data))throw new AzureSpeechError('GEMINI_SPEECH_INVALID_AUDIO',502);
    const audioBase64=normalizeWave(audio.data,'audio/wav','GEMINI_SPEECH_INVALID_AUDIO');
    return {audioBase64,mimeType:'audio/wav' as const,provider:'gemini',voice:'Charon'};
  }catch(error){if(error instanceof AzureSpeechError)throw error;throw new AzureSpeechError(bounded.aborted?'GEMINI_SPEECH_TIMEOUT':'GEMINI_SPEECH_UNAVAILABLE',bounded.aborted?504:503);}
}
