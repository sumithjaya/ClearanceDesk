"use client";
import { useRef,useState } from "react";
import { importCustomsCsv,customsCsvTotal } from "@/lib/customs-csv";
import type { CustomsItem } from "@/lib/customs-fields";

export function CustomsCsvImport({existingCount,onAppend}:{existingCount:number;onAppend:(items:CustomsItem[])=>void}) {
  const [text,setText]=useState("");
  const [preview,setPreview]=useState<CustomsItem[]>([]);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const sequence=useRef(0);
  async function selectFile(file:File|undefined) {
    const request=++sequence.current;setText("");setPreview([]);setError("");setMessage("");setLoading(false);
    if(!file){setLoading(false);return;}
    if(file.size>512*1024){setError("Use a CSV file under 512 KiB.");return;}
    if(!file.name.toLowerCase().endsWith(".csv")){setError("Choose a CSV file. In Excel, use Save As → CSV UTF-8.");return;}
    setLoading(true);
    try {const value=await file.text();if(request===sequence.current)setText(value);}
    catch {if(request===sequence.current)setError("The file could not be read. Try another CSV file.");}
    finally{if(request===sequence.current)setLoading(false);}
  }
  return <details className="customs-details"><summary>Import goods from CSV</summary><div className="stack">
    <p className="hint">Export the goods list from Excel as CSV UTF-8. Preview rows before adding them. Existing items remain unchanged; invoice totals and customs fields still need review.</p>
    <a href="/templates/customs-items.csv" download>Download goods-item CSV template</a>
    <label>Goods CSV file<input type="file" accept=".csv,text/csv" onChange={event=>void selectFile(event.target.files?.[0])}/></label>
    {error && <p role="alert" className="form-error">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    <div className="actions"><button type="button" className="button" disabled={loading || !text} onClick={()=>{
      setError("");setMessage("");setPreview([]);
      try {setPreview(importCustomsCsv(text,existingCount));}catch(error){setError(error instanceof Error?error.message:"Check the CSV file.");}
    }}>{loading?"Reading file…":"Preview items"}</button></div>
    {!!preview.length && <><p>{preview.length} items · Total FOB: {customsCsvTotal(preview)} (invoice currency)</p>
      <div className="table-wrap"><table><thead><tr><th>#</th><th>HS code</th><th>Goods</th><th>Quantity</th><th>Unit</th><th>FOB value</th></tr></thead><tbody>
        {preview.map((item,index)=><tr key={index}><td>{index+1}</td><td>{item.fields.hsCode}</td><td>{item.fields.description}</td><td>{item.fields.quantity}</td><td>{item.fields.unit}</td><td>{item.fields.invoiceFob}</td></tr>)}
      </tbody></table></div>
      <button type="button" className="button primary" onClick={()=>{
        if(existingCount+preview.length>500){setError("Adding these rows would exceed 500 items.");return;}
        onAppend(preview);setMessage(`Added ${preview.length} goods items. Save the job to keep them.`);setPreview([]);setText("");
      }}>Add {preview.length} items to job</button></>}
    <p className="hint">This imports structured CSV rows. PDF and native Excel workbook extraction are not included.</p>
  </div></details>;
}
