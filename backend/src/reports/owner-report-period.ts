import type { ReportGrain } from "./reports";

const DUSHANBE_OFFSET_MS=5*3_600_000;
const DAY_MS=86_400_000;
export function reviewedReportPeriod(grain:ReportGrain,date:string, clock=new Date()){
  if(!/^20\d\d-\d{2}-\d{2}$/.test(date))return null;
  const midnight=new Date(date+"T00:00:00.000Z");
  if(!Number.isFinite(midnight.getTime())||midnight.toISOString().slice(0,10)!==date)return null;
  const start=new Date(midnight), end=new Date(midnight);
  if(grain==="weekly"){
    start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7));
    end.setTime(start.getTime()+7*DAY_MS);
  } else if(grain==="monthly"){
    start.setUTCDate(1);end.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+1);
  }else end.setTime(start.getTime()+DAY_MS);
  const periodStart=new Date(start.getTime()-DUSHANBE_OFFSET_MS);
  const periodEnd=new Date(end.getTime()-DUSHANBE_OFFSET_MS);
  if(periodEnd>clock||periodStart.getUTCFullYear()<2020)return null;
  return {grain,periodKey:start.toISOString().slice(0,10),periodStart:periodStart.toISOString(),periodEnd:periodEnd.toISOString(),timezone:"Asia/Dushanbe"};
}
