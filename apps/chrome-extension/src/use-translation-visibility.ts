import {useEffect,useState} from 'react';
/** Do not start speculative paid work while the extension document is hidden. */
export function useTranslationVisibility(){
  const [visible,setVisible]=useState(()=>typeof document==='undefined'||!document.hidden);
  useEffect(()=>{
    const update=()=>setVisible(!document.hidden);
    document.addEventListener('visibilitychange',update);
    update();
    return ()=>document.removeEventListener('visibilitychange',update);
  },[]);
  return visible;
}
