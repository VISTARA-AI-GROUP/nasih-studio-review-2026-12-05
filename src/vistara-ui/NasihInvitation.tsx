import { useId } from 'react';
export function NasihInvitation({onClick, lang='ar'}: {onClick:()=>void;lang?:'ar'|'en'}) {
  const labelId=useId();
  return <div data-nasih-invitation="true" className="vistara-nasih-cta" dir={lang==='ar'?'rtl':'ltr'}>
    <p id={labelId}>{lang==='ar'?'استشر ناصح مستشارك للوصول':'Ask Nasih, your guide to get there'}</p>
    <button type="button" data-welcome-nasih="true" className="vistara-nasih-avatar" onClick={onClick} aria-labelledby={labelId}>
      <img src="/assets/identity/nasih-logo.png" alt="" draggable={false}/>
    </button>
  </div>;
}
