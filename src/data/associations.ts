import { collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { db } from '../firebase';
import type { Association, Team } from '../lib/associations';
import { AppError } from './groups';

export type AssociationData = { teams: Team[]; associations: Association[] };
export type AssociationInput = Omit<Association, 'id'>;
function firestore(): Firestore { if (!db) throw new AppError('unavailable'); return db; }
function validateTeam(input: Omit<Team,'id'>) { if (!input.name.trim() || !['even','wallet'].includes(input.spendMode) || new Set(input.memberUids).size !== input.memberUids.length || input.memberUids.some(uid => !uid)) throw new AppError('collision'); }
function validateAssociation(input: Omit<Association,'id'>) { if (!input.fromUnitId || !input.toUnitId || input.fromUnitId===input.toUnitId || !['manual','draw','mixed'].includes(input.mode) || typeof input.active!=='boolean') throw new AppError('collision'); }
export function subscribeAssociations(groupId:string, onChange:(data:AssociationData)=>void, onError?:(code:string)=>void):()=>void {
 if(!groupId){onError?.('invalid-group');return()=>undefined;} const f=firestore(); let teams:Team[]=[];let associations:Association[]=[];
 const emit=()=>onChange({teams,associations}); const a=onSnapshot(collection(f,'groups',groupId,'teams'),s=>{teams=s.docs.map(d=>({id:d.id,...d.data()} as Team));emit();},e=>onError?.(e.code));
 const b=onSnapshot(collection(f,'groups',groupId,'associations'),s=>{associations=s.docs.map(d=>({id:d.id,...d.data()} as Association));emit();},e=>onError?.(e.code)); return()=>{a();b();};
}
export async function createTeam(groupId:string, input:Omit<Team,'id'>):Promise<string>{validateTeam(input);const f=firestore();const ref=doc(collection(f,'groups',groupId,'teams'));await setDoc(ref,{...input,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});return ref.id;}
export async function updateTeam(groupId:string,id:string,input:Partial<Omit<Team,'id'>>):Promise<void>{if(!groupId||!id)throw new AppError('collision');if(input.name!==undefined&&!input.name.trim())throw new AppError('collision');if(input.memberUids&&new Set(input.memberUids).size!==input.memberUids.length)throw new AppError('collision');if(input.spendMode&&!['even','wallet'].includes(input.spendMode))throw new AppError('collision');await updateDoc(doc(firestore(),'groups',groupId,'teams',id),{...input,updatedAt:serverTimestamp()});}
export async function deleteTeam(groupId:string,id:string):Promise<void>{if(!groupId||!id)throw new AppError('collision');await deleteDoc(doc(firestore(),'groups',groupId,'teams',id));}
export async function createAssociation(groupId:string,input:Omit<Association,'id'>):Promise<string>{validateAssociation(input);const f=firestore();const ref=doc(collection(f,'groups',groupId,'associations'));await setDoc(ref,{...input,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});return ref.id;}
export async function updateAssociation(groupId:string,id:string,input:Partial<Omit<Association,'id'>>):Promise<void>{if(!groupId||!id)throw new AppError('collision');if(input.fromUnitId&&input.fromUnitId===input.toUnitId)throw new AppError('collision');await updateDoc(doc(firestore(),'groups',groupId,'associations',id),{...input,updatedAt:serverTimestamp()});}
export async function deleteAssociation(groupId:string,id:string):Promise<void>{if(!groupId||!id)throw new AppError('collision');await deleteDoc(doc(firestore(),'groups',groupId,'associations',id));}
