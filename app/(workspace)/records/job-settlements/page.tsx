import { ClearanceRegister } from "@/components/clearance-register";
export default function Page({searchParams}:{searchParams:Promise<{q?:string;status?:string;page?:string}>}) {return <ClearanceRegister view="job-settlements" searchParams={searchParams}/>;}
