"use client";

import Link from "next/link";
import Image from "next/image";
import { WorkspaceIcon, type WorkspaceIconName } from "./workspace-icon";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { SignOut } from "./login-form";

export type NavigationGroup = { title: string; items: { title: string; href: string }[] };

export function Sidebar({ groups, user }: { groups: NavigationGroup[]; user: string }) {
  const path = usePathname();
  const search = useSearchParams();
  const activeHref=groups.flatMap(group=>group.items).filter(item=>{
    const [pathname,query]=item.href.split('?');
    return (path===pathname || (pathname!=='/' && path.startsWith(pathname+'/'))) && (!query || [...new URLSearchParams(query)].every(([key,value])=>search.get(key)===value));
  }).sort((a,b)=>b.href.length-a.href.length)[0]?.href;
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="mobile-menu button" onClick={() => setOpen(!open)} aria-label={open ? "Close navigation menu" : "Open navigation menu"} aria-expanded={open} aria-controls="navigation"><WorkspaceIcon name={open ? "close" : "menu"} /></button>
    <aside className={`sidebar ${open ? "sidebar-open" : ""}`} id="navigation">
      <Link className="brand" href="/"><Image src="/login/clearance-mark.webp" width={61} height={40} alt="" unoptimized /><span className="brand-wordmark">Clearance <b>Desk</b><small>CUSTOMS &amp; FREIGHT ERP</small></span></Link>
      <Link className="button sidebar-create" href="/records/job/new" onClick={() => setOpen(false)}>+ New Job</Link>
      <nav aria-label="Main navigation">
        {groups.map(group => <section className="nav-group" key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map(item => {
            const active = item.href===activeHref || (item.href==='/finance/petty-cash' && path==='/accounts/petty-cash');
            return <Link key={item.href} className={active ? "nav-active" : undefined} href={item.href}
              aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}><WorkspaceIcon name={navigationIcon(item.href)} /><span>{item.title}</span></Link>;
          })}
        </section>)}
      </nav>
      <div className="sidebar-footer"><strong>{user}</strong><SignOut /></div>
    </aside>
  </>;
}

function navigationIcon(href:string):WorkspaceIconName {
 if(href === "/")return "dashboard";
 if(href.includes("transport"))return "truck";
 if(href.includes("approvals"))return "check";
 if(href.includes("job"))return "job";
 if(  href.includes("hr") || href.includes("users"))return "users";
  if(href.includes("client")  )return "clients";
   if(href.includes("supplier")  )return "suppliers";
 if(href.includes("account") || href.includes("voucher") || href.includes("receipt"))return "wallet";
 return "document";
}
