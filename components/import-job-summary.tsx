import {customsHeaderSections,customsItemFields,customsTables,type CustomsField,type CustomsRow,type CustomsTable,type ImportDeclaration} from "@/lib/customs-fields";
function Values({fields,values}:{fields:CustomsField[];values:CustomsRow}) {
 return <dl className="detail-list">{fields.filter(field=>values[field.key]).map(field=><div key={field.key}><dt>{field.label}</dt><dd>{values[field.key]}</dd></div>)}</dl>;
}
function Rows({table,rows}:{table:CustomsTable;rows:CustomsRow[]}) {
 if(!rows.length)return null;
 return <section><h3>{customsTables[table].title}</h3>{rows.map((row,index)=><div className="customs-row" key={index}><Values fields={customsTables[table].fields} values={row}/></div>)}</section>;
}
export function ImportJobSummary({data}:{data?:ImportDeclaration}) {
 if(!data)return <section className="panel">No item-level declaration has been entered for this job.</section>;
 return <div className="stack"><p className="hint">Recorded import declaration data. Confirm customs codes, rates and assessment in ASYCUDA.</p>
 {customsHeaderSections.map(section=><section className="panel" key={section.title}><h2>{section.title}</h2><Values fields={section.fields} values={data.header}/></section>)}
 <section className="panel">{(["values","documents","extra"] as const).map(table=><Rows key={table} table={table} rows={data[table]}/>)}</section>
 {data.items.map((item,index)=><section className="panel" key={index}><h2>Item {index+1} · {item.fields.description || "Goods"}</h2><Values fields={customsItemFields} values={item.fields}/>
 {(Object.keys(customsTables) as CustomsTable[]).map(table=><Rows key={table} table={table} rows={item[table]}/>)}</section>)}
 </div>;
}
