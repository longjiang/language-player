'use client';
import { useSession } from 'next-auth/react';
/** Unresolved and signed-out sessions must never start generated translations. */
export function useTranslationOwner():string|null{
 const {data,status}=useSession();
 const user=data?.user as {id?:string;accessToken?:string}|undefined;
 return status==='authenticated'&&user?.id&&user.accessToken?String(user.id):null;
}
