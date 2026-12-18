import React from 'react';
import { CheckCircle2, FileText, Layers3 } from 'lucide-react';

export function activityDataSourceLabel(values) {
  const sources=Array.isArray(values)?values:[values];
  if(!sources.length || sources.some(value=>!['summary','detail','snapshot'].includes(value)))return '資料來源尚無法確認';
  const unique=new Set(sources);
  if(unique.size>1)return '部分使用彙整，其餘依回報明細計算';
  if(unique.has('summary'))return '已使用彙整資料';
  if(unique.has('snapshot'))return '已載入結案資料';
  return '目前依回報明細計算';
}
export default function ActivityDataSource({sources}) {
  const label=activityDataSourceLabel(sources);
  const values=Array.isArray(sources)?sources:[sources];
  const isSummary=values.length>0&&values.every(value=>value==='summary');
  const Icon=isSummary?CheckCircle2:values.includes('summary')?Layers3:FileText;
  return <div role="status" className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${isSummary?'border-emerald-100 bg-emerald-50 text-emerald-700':'border-stone-200 bg-stone-50 text-stone-600'}`}><Icon size={15} aria-hidden="true"/><span>{label}</span></div>;
}
