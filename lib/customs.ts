import { z } from "zod";
import { customsHeaderSections,customsItemFields,customsTables,emptyImportDeclaration,type CustomsField,type CustomsRow,type ImportDeclaration } from "./customs-fields";
const row=z.record(z.string().max(80),z.string().trim().max(2000));
const list=z.array(row).max(100);
const item=z.object({fields:row,values:list,units:list,taxes:list,documents:list,containers:list,vehicles:list,extra:list});
const schema=z.object({version:z.literal(1),header:row,items:z.array(item).max(500),values:list,documents:list,extra:list});
export function parseImportDeclaration(raw:FormDataEntryValue|null):ImportDeclaration {
  if(!raw)return emptyImportDeclaration();
  if(typeof raw!=="string" || raw.length>700000)throw new Error("The import declaration is too large.");
  let data;
  try {data=schema.parse(JSON.parse(raw));}catch {throw new Error("Invalid import declaration data. Review the item lines and try again.");}
  checkData(data,false);return data;
}
export function decimalUnits(value:string) {const [whole,fraction=""]=value.split(".");return BigInt(whole||"0")*1000000n+BigInt(fraction.padEnd(6,"0"));}
function checkFields(values:CustomsRow,fields:CustomsField[],required:boolean,context:string) {
  const known=new Set(fields.map(f=>f.key));
  if(Object.keys(values).some(key=>!known.has(key)))throw new Error(`${context}: use Other ASYCUDA fields for additional information.`);
  for(const field of fields) {
    const value=values[field.key]||"";
    if(required && field.required && !value)throw new Error(`${context}: enter ${field.label}.`);
    if(!value)continue;
    if(field.type==="decimal" && !/^\d{1,15}(\.\d{1,6})?$/.test(value))throw new Error(`${context}: ${field.label} must be a nonnegative number with up to 6 decimal places.`);
    if(field.type==="integer" && !/^\d{1,9}$/.test(value))throw new Error(`${context}: ${field.label} must be a whole number.`);
    if(field.type==="date" && !z.iso.date().safeParse(value).success)throw new Error(`${context}: enter a valid ${field.label}.`);
  }
}
function checkData(data:ImportDeclaration,required:boolean) {
  checkFields(data.header,customsHeaderSections.flatMap(s=>s.fields),required,"Declaration");
  if(required && !data.items.length)throw new Error("Add at least one customs item before submitting this import job.");
  for(const key of ["values","documents","extra"] as const)data[key].forEach((values,i)=>checkFields(values,customsTables[key].fields,required,`${customsTables[key].title} ${i+1}`));
  data.items.forEach((item,i)=>{
    const context=`Item ${i+1}`;
    checkFields(item.fields,customsItemFields,required,context);
    for(const key of Object.keys(customsTables) as (keyof typeof customsTables)[])item[key].forEach((values,n)=>checkFields(values,customsTables[key].fields,required,`${context}, ${customsTables[key].title} ${n+1}`));
    if(item.fields.hsCode && !/^\d{8}(\d{2})?$/.test(item.fields.hsCode))throw new Error(`${context}: HS code must contain 8 or 10 digits.`);
    if(item.fields.origin && !/^[A-Z]{2}$/.test(item.fields.origin))throw new Error(`${context}: use a two-letter origin country code.`);
    if(item.fields.netMass && item.fields.grossMass && decimalUnits(item.fields.netMass)>decimalUnits(item.fields.grossMass))throw new Error(`${context}: net mass cannot exceed gross mass.`);
    if(required && (decimalUnits(item.fields.quantity)<=0n || decimalUnits(item.fields.grossMass)<=0n || decimalUnits(item.fields.netMass)<=0n))throw new Error(`${context}: quantity and weights must be positive.`);
  });
  if(data.header.currency && !/^[A-Z]{3}$/.test(data.header.currency))throw new Error("Use a three-letter invoice currency code.");
  if(data.header.destinationCountry && data.header.destinationCountry!=="LK")throw new Error("Import destination must be LK for Sri Lanka.");
  if(required) {
    if(decimalUnits(data.header.exchangeRate)<=0n)throw new Error("Customs exchange rate must be positive.");
    const sum=(key:string)=>data.items.reduce((total,item)=>total+decimalUnits(item.fields[key]||"0"),0n);
    if(sum("invoiceFob")!==decimalUnits(data.header.invoiceFob))throw new Error("Item FOB values must equal the declaration's total FOB value.");
    if(sum("grossMass")!==decimalUnits(data.header.grossMass))throw new Error("Item gross weights must equal the declaration's total gross weight.");
  }
}
export function validateImportDeclaration(data:ImportDeclaration|undefined) {checkData(schema.parse(data || emptyImportDeclaration()),true);}
