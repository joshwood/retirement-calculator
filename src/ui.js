export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const dollars = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0})
export const money=n=>dollars.format(Math.abs(n)<0.5?0:n)
export const compact=n=>Math.abs(n)>=1e6?'$'+(n/1e6).toFixed(2)+'M':Math.abs(n)>=1000?'$'+(n/1000).toFixed(0)+'k':money(n)
export const dateLabel=s=>!s?'Ongoing':['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(s.slice(5,7))-1]+' '+s.slice(0,4)
export const pct=n=>Number(n.toFixed(2))+'%'
import {drawIcon} from './icons.js'
export const icon=drawIcon
