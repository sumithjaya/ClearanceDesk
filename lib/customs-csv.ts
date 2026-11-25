import { readCsv } from "./csv";
import { parseImportDeclaration, decimalUnits } from "./customs";
import { customsItemFields, emptyCustomsItem, emptyImportDeclaration, type CustomsItem } from "./customs-fields";

const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,"");
const columns=new Map(customsItemFields.flatMap(field=>[[normalize(field.key),field.key],[normalize(field.label),field.key]]));
const minimum=["description","hsCode","quantity","unit","invoiceFob"];
export function importCustomsCsv(text:string,existingCount=0):CustomsItem[] {
  if(new TextEncoder().encode(text).length>512*1024)throw new Error("Use a CSV file under 512 KiB.");
  const [head,...rows]=readCsv(text);
  if(!head || !rows.length)throw new Error("Include a header row and at least one goods item.");
  if(rows.length+existingCount>500)throw new Error("A job can contain at most 500 goods items, including existing rows.");
  const keys=head.map(label=>{
    const key=columns.get(normalize(label));
    if(!key)throw new Error(`Unknown column: ${label || "(blank)"}. Use the CSV template headers.`);
    return key;
  });
  if(new Set(keys).size!==keys.length)throw new Error("Duplicate CSV columns are not allowed.");
  if(minimum.some(key=>!keys.includes(key)))throw new Error("Include description, hsCode, quantity, unit and invoiceFob columns.");
  const items=rows.map((row,index)=>{
    if(row.length!==keys.length)throw new Error(`Row ${index+2}: column count does not match the header. Quote descriptions containing commas.`);
    const item=emptyCustomsItem();
    keys.forEach((key,column)=>{item.fields[key]=row[column];});
    if(minimum.some(key=>!item.fields[key]))throw new Error(`Row ${index+2}: complete description, HS code, quantity, unit and FOB value.`);
    // Accept the printed HS format but retain the exact digits, including leading zeroes.
    item.fields.hsCode=item.fields.hsCode.replace(/[.\s]/g,"");
    if(item.fields.origin)item.fields.origin=item.fields.origin.toUpperCase();
    const declaration=emptyImportDeclaration();declaration.items=[item];
    try {parseImportDeclaration(JSON.stringify(declaration));}
    catch(error){throw new Error(`Row ${index+2}: ${error instanceof Error?error.message:"Invalid goods data."}`);}
    if(decimalUnits(item.fields.quantity)<=0n)throw new Error(`Row ${index+2}: quantity must be greater than zero.`);
    return item;
  });
  return items;
}
export function customsCsvTotal(items:CustomsItem[]) {
  const total=items.reduce((sum,item)=>sum+decimalUnits(item.fields.invoiceFob),0n);
  const fraction=(total%1000000n).toString().padStart(6,"0").replace(/0+$/,"");
  return (total/1000000n).toString()+(fraction?"."+fraction:"");
}
