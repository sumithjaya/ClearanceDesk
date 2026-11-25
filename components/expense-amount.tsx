"use client";
import { useState } from "react";

export function ExpenseAmount({currency,base,additional}:{currency:string;base?:string;additional?:string}) {
  const [amount,setAmount]=useState(base ?? "");
  const [extra,setExtra]=useState(additional ?? "0.00");
  const digits = new Intl.NumberFormat("en",{style:"currency",currency}).resolvedOptions().maximumFractionDigits ?? 2;
  function minor(value:string) {
    const match=/^(\d{1,12})(?:\.(\d+))?$/.exec(value.trim() || "0");
    if(!match || (match[2]?.length ?? 0)>digits)return null;
    return BigInt(match[1]+(match[2] || "").padEnd(digits,"0"));
  }
  const a=minor(amount),b=minor(extra);
  const raw=a===null || b===null ? null : (a+b).toString().padStart(digits+1,"0");
  const total=raw===null ? "Check amounts" : digits ? `${raw.slice(0,-digits)}.${raw.slice(-digits)}` : raw;
  return <>
    <label>Base amount ({currency})<input name="amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={event=>setAmount(event.target.value)}/></label>
    <label>Additional cost ({currency})<input name="additional_cost" inputMode="decimal" placeholder="0.00" value={extra} onChange={event=>setExtra(event.target.value)}/></label>
    <p aria-live="polite">Total expense: <strong>{total} {currency}</strong></p>
  </>;
}
