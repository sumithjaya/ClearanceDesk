export type CustomsField = {key:string;label:string;required:boolean;type:string};
const fields=(lines:string):CustomsField[]=>lines.trim().split("\n").map(line=>{
  const [key,label,required,type]=line.trim().split("|");return {key,label,required:required==="!",type:type||"text"};
});
export const customsHeaderSections = [
  {title:"Declaration",fields:fields(`office|Clearance office code|!
procedure|Import declaration / general procedure|!
reference|Declarant reference
manifest|Manifest reference|!
declarationDate|Declaration date|!|date
packages|Total packages|!|integer
registration|CusDec registration number
registrationDate|Registration date||date
assessment|Assessment number
assessmentDate|Assessment date||date
customsReceipt|Customs payment receipt
receiptDate|Customs payment date||date`)},
  {title:"Importer, overseas supplier and declarant",fields:fields(`importerTin|Importer TIN|!
importerVat|Importer VAT registration
importerName|Importer name|!
importerAddress|Importer address|!
exporterName|Overseas exporter name|!
exporterAddress|Overseas exporter address|!
exporterCode|Exporter code
declarantTin|Declarant TIN|!
declarantName|Declarant name|!
representative|Declarant representative
financialCode|Financial account holder code
financialName|Financial account holder name`)},
  {title:"Countries and transport",fields:fields(`exportCountry|Country of export (code)|!
originCountry|Country of origin (code)|!
destinationCountry|Destination country (code)|!
tradingCountry|Trading country (code)
firstDestination|First destination (code)
vessel|Vessel / flight identification|!
flag|Transport nationality
voyage|Voyage / flight number
arrivalDate|Arrival date||date
borderMode|Border transport mode code|!
inlandMode|Inland transport mode code
borderIdentity|Border transport identification
borderNationality|Border transport nationality
entryOffice|Office of entry code|!
loadingPlace|Loading location
dischargePort|Port of discharge
eta|Expected arrival (ETA)||date
etd|Expected departure (ETD)||date
goodsLocation|Location of goods
warehouse|Warehouse code
warehouseDays|Warehouse period (days)||integer
billOfLading|Bill of lading / airway bill|!
deliveryOrder|Delivery order reference
deliveryOrderDate|Delivery order date||date`)},
  {title:"Invoice, bank and valuation",fields:fields(`invoiceNumber|Commercial invoice number|!
invoiceDate|Commercial invoice date|!|date
currency|Invoice currency (ISO code)|!
invoiceFob|Total FOB invoice value|!|decimal
exchangeRate|Customs exchange rate|!|decimal
deliveryTerms|Delivery terms code|!
deliveryPlace|Delivery place
bankCode|Bank code
bankBranch|Bank branch code
bankReference|Bank / LC reference
paymentTerms|Terms of payment code
paymentMode|Customs payment mode
transaction1|Transaction nature code 1
transaction2|Transaction nature code 2
deferredReference|Deferred payment reference
valuationMode|Valuation apportionment method
grossMass|Total gross mass (kg)|!|decimal
cif|Declared CIF (LKR)||decimal
guaranteeName|Guarantee holder
guaranteeAmount|Guarantee amount (LKR)||decimal
guaranteeDate|Guarantee date||date
declarationPlace|Place of declaration
information|Additional declaration information`)},
];
export const customsItemFields=fields(`description|Detailed goods description|!
commercialDescription|Trade description / model
hsCode|HS commodity code (8 or 10 digits)|!
precision1|HS precision 1
precision2|HS precision 2
precision3|HS precision 3
precision4|HS precision 4
origin|Item origin country (code)|!
originRegion|Origin region
procedure|Extended procedure code|!
nationalProcedure|National procedure code
preference|Preference code
quota|Quota code / reference
packages|Number of packages|!|integer
packageType|Package type code|!
marks|Package marks and numbers
marks2|Additional marks
grossMass|Gross mass (kg)|!|decimal
netMass|Net mass (kg)|!|decimal
quantity|Invoice quantity|!|decimal
unit|Invoice unit|!
invoiceFob|Item FOB value (invoice currency)|!|decimal
unitPrice|Unit price (invoice currency)||decimal
valuationMethod|Valuation method code
adjustment|Valuation adjustment factor||decimal
statisticalValue|Statistical value (LKR)||decimal
cif|Item CIF (LKR)||decimal
previousDocument|Previous document / B/L reference
summarySerial|Summary declaration serial
previousWarehouse|Previous warehouse code
licence|Licence / permit number
licenceDebit|Value used against licence||decimal
additionalCode|Additional information code
notes|Item notes`);
export const customsTables = {
  values:{title:"Valuation components",fields:fields(`component|Component (freight, insurance, other cost, deduction)|!
currency|Currency code|!
amount|Foreign amount|!|decimal
rate|Exchange rate|!|decimal
localAmount|Amount in LKR||decimal`)},
  units:{title:"Supplementary units",fields:fields(`code|Unit code|!
quantity|Quantity|!|decimal`)},
  taxes:{title:"Item duties and taxes",fields:fields(`code|Tax / duty code|!
base|Tax base|!|decimal
rate|Rate|!|decimal
amount|Assessed amount (LKR)|!|decimal
payment|Payment mode
calculation|Calculation type`)},
  documents:{title:"Supporting document references",fields:fields(`code|Document code / type|!
reference|Document reference|!
date|Document date||date
expiry|Expiry date||date
value|Licence debit value||decimal
notes|Document notes / attachment filename`)},
  containers:{title:"Item containers",fields:fields(`number|Container number|!
type|Container size / type
seal|Seal number
packages|Packages in this container||integer
grossMass|Gross mass in container (kg)||decimal`)},
  vehicles:{title:"Item vehicles",fields:fields(`chassis|Chassis / VIN|!
engine|Engine number
fuel|Fuel type
capacity|Engine capacity||decimal
registration|First registration date||date
year|Year of manufacture||integer
make|Make
model|Model`)},
  extra:{title:"Other ASYCUDA fields",fields:fields(`field|Field / cage / tag name|!
value|Value|!`)},
};
export type CustomsTable = keyof typeof customsTables;
export type CustomsRow=Record<string,string>;
export type CustomsItem={fields:CustomsRow} & Record<CustomsTable,CustomsRow[]>;
export type ImportDeclaration={version:1;header:CustomsRow;items:CustomsItem[];values:CustomsRow[];documents:CustomsRow[];extra:CustomsRow[]};
export function emptyCustomsItem():CustomsItem {return {fields:{},values:[],units:[],taxes:[],documents:[],containers:[],vehicles:[],extra:[]};}
export function emptyImportDeclaration():ImportDeclaration {return {version:1,header:{destinationCountry:"LK"},items:[],values:[],documents:[],extra:[]};}
