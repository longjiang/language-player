import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useContext, useEffect, useState } from 'react';
/** Native translation work is useful only in the focused foreground screen. */
import {TranslationDemandScope} from './translation-demand-scope';
export function useTranslationDemandActive(){
  const scope=useContext(TranslationDemandScope);
  const focused=useIsFocused();
  const [foreground,setForeground]=useState(AppState.currentState==='active');
  useEffect(()=>{
    setForeground(AppState.currentState==='active');
    const subscription=AppState.addEventListener('change',state=>setForeground(state==='active'));
    return()=>subscription.remove();
  },[]);
  return scope&&focused&&foreground;
}
