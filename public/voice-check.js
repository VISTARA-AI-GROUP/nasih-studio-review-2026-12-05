const synth = window.speechSynthesis, select = document.querySelector('#voices'), status = document.querySelector('#status');
let voices = [], utterance = null, timer;
const result = {checkedAt:new Date().toISOString(), speechSupported:!!synth, arabicVoices:[], speakerTest:'not_run', arabicSpeech:'not_run'};
const show = () => document.querySelector('#report').textContent = JSON.stringify(result,null,2);
function refresh(){
 voices = synth?.getVoices().filter(v=>/^ar(?:-|$)/i.test(v.lang)) || [];
 select.replaceChildren(...voices.map((v,i)=>new Option(`${v.name} (${v.lang})`,String(i))));
 result.arabicVoices = voices.map(v=>({name:v.name,lang:v.lang,localService:v.localService}));
 document.querySelector('#speak').disabled = !voices.length;
 status.textContent = voices.length ? 'يوجد صوت عربي. اضغط «اختبار النطق العربي».' : 'لم يظهر صوت عربي في هذا المتصفح.';show();
}
document.querySelector('#refresh').onclick=refresh;
synth?.addEventListener('voiceschanged',refresh);refresh();setTimeout(refresh,1000);
function stop(){clearTimeout(timer);utterance=null;synth?.cancel();}
document.querySelector('#stop').onclick=()=>{stop();result.arabicSpeech='stopped';status.textContent='تم إيقاف الاختبار.';show();};
document.querySelector('#speak').onclick=()=>{
 stop();const voice=voices[Number(select.value)];if(!voice)return;
 const u=new SpeechSynthesisUtterance('أهلاً يا حسام. أنا ناصح، وهذا اختبار للصوت العربي.');utterance=u;u.voice=voice;u.lang=voice.lang;u.rate=1;
 result.arabicSpeech='waiting';status.textContent='في انتظار بدء النطق…';show();
 timer=setTimeout(()=>{if(utterance!==u)return;stop();result.arabicSpeech='did_not_start';status.textContent='الصوت موجود لكنه لم يبدأ. انسخ نتيجة الفحص.';show();},8000);
 u.onstart=()=>{if(utterance!==u)return;clearTimeout(timer);result.arabicSpeech='started';status.textContent='المتصفح بدأ النطق. تأكد أنك تسمع الجملة العربية.';show();};
 u.onend=()=>{if(utterance!==u)return;clearTimeout(timer);utterance=null;result.arabicSpeech='completed';status.textContent='انتهى تشغيل الجملة. إن لم تسمعها، راجع صوت الجهاز ومخرج السماعات.';show();};
 u.onerror=e=>{if(utterance!==u)return;clearTimeout(timer);utterance=null;result.arabicSpeech='error:'+e.error;status.textContent='تعذر النطق: '+e.error;show();};synth.speak(u);
};
document.querySelector('#tone').onclick=async()=>{
 try{const ctx=new(window.AudioContext||window.webkitAudioContext)();await ctx.resume();const oscillator=ctx.createOscillator(),gain=ctx.createGain();gain.gain.value=.06;oscillator.frequency.value=660;oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start();oscillator.stop(ctx.currentTime+.35);oscillator.onended=()=>ctx.close();result.speakerTest='tone_played';status.textContent='تم تشغيل نغمة قصيرة. تأكد أنك سمعتها، ثم جرّب النطق العربي.';}
 catch{result.speakerTest='failed';status.textContent='تعذر تشغيل النغمة. راجع السماعات وصوت المتصفح.';}show();
};
document.querySelector('#copy').onclick=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));status.textContent='تم نسخ نتيجة الفحص.';}catch{status.textContent='حدد النص الظاهر وانسخه يدوياً.';}};
window.addEventListener('pagehide',stop);
